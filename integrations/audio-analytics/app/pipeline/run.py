"""Разбор одной смены: звук → речь → расшифровка → разговоры → оценки → итоги."""
import json
import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

from .. import storage
from ..config import get_settings
from . import audio_prep
from .asr import AsrResult, Word, get_asr
from .cost import compute_cost
from .llm import PROMPTS, LlmClient, group_metrics
from .script import knowledge, with_rules
from .segmentation import Turn, render_transcript, split_into_blocks, words_to_turns
from .vad import find_speech_regions

logger = logging.getLogger(__name__)

ANALYZABLE_TYPES = ("sale", "consultation", "refusal")
# Реплики храним и у сервисных разговоров: их видно в отчёте, даже если они не
# оценивались. Личные разговоры не храним вовсе.
STORED_TYPES = (*ANALYZABLE_TYPES, "service")

# Формат сохранённой расшифровки: слова с таймкодами по исходной записи —
# пересчёт по новым метрикам не платит за распознавание второй раз.
TRANSCRIPT_FORMAT = 2


class PipelineError(RuntimeError):
    """Ошибка, текст которой предназначен человеку в портале."""


def metric_types(settings) -> tuple[str, ...]:
    """Какие разговоры оцениваются по метрикам: метрики написаны под продажу,
    а сервисных разговоров в смене много, и каждый стоит запроса."""
    return ANALYZABLE_TYPES + (("service",) if settings.llm_metrics_on_service else ())


def skip_reason(d_type: str, turns: int, types: tuple[str, ...], min_turns: int) -> str | None:
    """Почему разговор не оценивается; None — оценивается."""
    if d_type not in STORED_TYPES:
        return "irrelevant"
    if d_type not in types:
        return "service"
    if turns < max(1, min_turns):
        return "short"
    return None


@dataclass
class DialogResult:
    start_s: float
    end_s: float
    type: str
    brief: str
    turns: list[Turn]
    # (id метрики, ответ normalize_metric_eval)
    evaluations: list[tuple[uuid.UUID, dict]] = field(default_factory=list)
    id: uuid.UUID = field(default_factory=uuid.uuid4)
    # Почему без оценки: service / short / no_script / failed — портал объясняет.
    skip_reason: str | None = None


def _saved_words(db: psycopg.Connection, recording_id: uuid.UUID) -> AsrResult | None:
    """Расшифровка прошлого разбора, если она сохранилась."""
    row = db.execute(
        "select key from public.audio_transcripts where recording_id = %s", (recording_id,)
    ).fetchone()
    if not row or not row["key"]:
        return None
    try:
        payload = json.loads(storage.get_bytes(row["key"]))
    except Exception as e:  # noqa: BLE001 — расшифровки нет, распознаём заново
        logger.warning("saved transcript of %s unreadable: %s", recording_id, e)
        return None
    if not isinstance(payload, dict) or payload.get("format") != TRANSCRIPT_FORMAT:
        return None
    return AsrResult(
        provider=str(payload.get("provider", "elevenlabs")),
        language=str(payload.get("language", "")),
        text=str(payload.get("text", "")),
        words=[
            Word(
                text=str(w.get("text", "")),
                start=float(w.get("start", 0.0)),
                end=float(w.get("end", 0.0)),
                speaker=str(w.get("speaker", "speaker_0")),
            )
            for w in payload.get("words", [])
        ],
    )


def _transcribe(
    db: psycopg.Connection, recording_id: uuid.UUID, tmp: Path, progress: Callable[[str], None]
) -> tuple[AsrResult | None, float]:
    """Скачать части, склеить, найти речь и распознать её. Возвращает
    расшифровку (None — речи нет) и сколько секунд распознано (за них платим)."""
    settings = get_settings()
    rid = str(recording_id)
    segments = db.execute(
        "select idx, key from public.audio_segments where recording_id = %s order by idx",
        (recording_id,),
    ).fetchall()
    if not segments:
        raise PipelineError("в смене нет ни одной части записи")

    parts = []
    for seg in segments:
        path = tmp / f"seg_{seg['idx']:05d}.opus"
        try:
            storage.download_file(seg["key"], str(path))
        except Exception as e:
            if storage.is_missing(e):
                raise PipelineError(
                    "файлов записи в хранилище уже нет: они стираются по сроку хранения"
                ) from e
            raise
        parts.append(str(path))

    merged = tmp / "merged.opus"
    audio_prep.merge_segments(parts, str(merged))
    for part in parts:
        Path(part).unlink(missing_ok=True)
    storage.upload_file(storage.merged_key(rid), str(merged), content_type="audio/ogg")
    db.execute(
        "update public.audio_recordings set audio_key = %s, total_duration_s = %s where id = %s",
        (storage.merged_key(rid), audio_prep.probe_duration_s(str(merged)), recording_id),
    )

    progress("поиск речи")
    wav = tmp / "day.wav"
    audio_prep.to_wav_16k_mono(str(merged), str(wav))
    regions = find_speech_regions(
        str(wav),
        threshold=settings.vad_threshold,
        min_speech_ms=settings.vad_min_speech_ms,
        min_silence_ms=settings.vad_min_silence_ms,
    )
    if not regions:
        return None, 0.0
    speech = tmp / "speech.wav"
    timeline = audio_prep.cut_speech_only(str(wav), regions, str(speech))
    # Дальше нужна только вырезанная речь; WAV смены — полтора гигабайта.
    wav.unlink(missing_ok=True)
    seconds = sum(entry["duration"] for entry in timeline)

    progress(f"распознавание речи ({seconds / 60:.0f} мин)")
    asr = get_asr().transcribe(str(speech))
    mapper = audio_prep.TimelineMapper(timeline)
    for w in asr.words:
        w.start = mapper.to_original(w.start)
        w.end = max(w.start, mapper.to_original(w.end))

    key = storage.transcript_key(rid)
    storage.upload_bytes(
        key,
        json.dumps(
            {
                "format": TRANSCRIPT_FORMAT,
                "provider": asr.provider,
                "language": asr.language,
                "text": asr.text,
                "words": [
                    {"text": w.text, "start": w.start, "end": w.end, "speaker": w.speaker}
                    for w in asr.words
                ],
                "raw": asr.raw or {},
            },
            ensure_ascii=False,
        ).encode(),
        content_type="application/json",
    )
    # Расшифровка оплачена и сохранена: сорвётся что-то дальше — повтор возьмёт
    # её, а не распознает заново.
    with db.transaction():
        db.execute(
            """insert into public.audio_transcripts (recording_id, provider, language, key, text, created_at)
               values (%s, %s, %s, %s, %s, now())
               on conflict (recording_id) do update set provider = excluded.provider,
                 language = excluded.language, key = excluded.key, text = excluded.text, created_at = now()""",
            (recording_id, asr.provider, asr.language, key,
             render_transcript(words_to_turns(asr.words))),
        )
        db.execute(
            """update public.audio_recordings
                  set full_rerun = false, speech_duration_s = %s, asr_seconds = %s where id = %s""",
            (seconds, seconds, recording_id),
        )
    return asr, seconds


def _evaluate(
    llm: LlmClient,
    dialogs: list[DialogResult],
    metrics: list[dict],
    progress: Callable[[str], None],
    about: str = "",
) -> dict:
    """Оценить разговоры по метрикам. Упавший запрос не стоит всего отчёта."""
    settings = get_settings()
    types = metric_types(settings)
    # Все метрики разговора — одним запросом; очень длинные наборы делятся.
    groups = group_metrics(metrics, settings.llm_metrics_batch_chars, size=lambda m: len(m["prompt"]))
    count = {"service": 0, "short": 0, "failed": 0, "done": 0, "applicable": 0}
    todo = []
    for d in dialogs:
        reason = skip_reason(d.type, len(d.turns), types, settings.llm_min_dialog_turns)
        if reason is None and not metrics:
            reason = "no_script"
        d.skip_reason = reason
        if reason is None:
            todo.append(d)
        elif reason in count:
            count[reason] += 1

    for i, d in enumerate(todo, start=1):
        progress(f"оценка разговоров по метрикам: {i} из {len(todo)}")
        text = render_transcript(d.turns)
        for group in groups:
            try:
                results = llm.evaluate_metrics(text, group, settings.llm_model_stage2, about)
            except Exception as e:  # noqa: BLE001
                count["failed"] += len(group)
                logger.warning("metrics failed on dialog at %.1fs: %s", d.start_s, e)
                continue
            for metric, result in zip(group, results):
                if result is None:
                    count["failed"] += 1
                    continue
                d.evaluations.append((metric["id"], result))
                count["done"] += 1
                count["applicable"] += bool(result["applicable"])
        if not d.evaluations:
            d.skip_reason = "failed"
    return count


def _save(
    db: psycopg.Connection,
    recording_id: uuid.UUID,
    dialogs: list[DialogResult],
    summary: dict | None,
    asr_seconds: float,
    llm: LlmClient,
) -> None:
    """Прежний разбор заменяется новым одной транзакцией: сорвавшийся пересчёт
    не оставляет смену без отчёта."""
    clients = [d for d in dialogs if d.type in ANALYZABLE_TYPES]
    cost = compute_cost(asr_seconds, llm.usage.cost_usd, get_settings().price_asr_per_hour_usd)
    with db.transaction(), db.cursor() as cur:
        cur.execute("delete from public.audio_dialogs where recording_id = %s", (recording_id,))
        cur.executemany(
            """insert into public.audio_dialogs (id, recording_id, start_s, end_s, type, brief, skip_reason)
               values (%s, %s, %s, %s, %s, %s, %s)""",
            [(d.id, recording_id, d.start_s, d.end_s, d.type, d.brief, d.skip_reason) for d in dialogs],
        )
        cur.executemany(
            """insert into public.audio_turns (dialog_id, speaker, start_s, end_s, text)
               values (%s, %s, %s, %s, %s)""",
            [
                (d.id, t.speaker, t.start, t.end, t.text)
                for d in dialogs if d.type in STORED_TYPES for t in d.turns
            ],
        )
        # Метрику могли удалить, пока смена разбиралась, — её оценка не нужна.
        cur.executemany(
            """insert into public.audio_evaluations
                 (dialog_id, metric_id, recording_id, applicable, score, good, bad, comment)
               select %s, m.id, %s, %s, %s, %s, %s, %s from public.audio_metrics m where m.id = %s""",
            [
                (d.id, recording_id, r["applicable"], r["score"], Jsonb(r["good"]), Jsonb(r["bad"]),
                 r["comment"], metric_id)
                for d in dialogs for metric_id, r in d.evaluations
            ],
        )
        cur.execute(
            """update public.audio_recordings
                  set dialogs_total = %s, sales_count = %s, summary = %s, asr_seconds = %s,
                      llm_input_tokens = %s, llm_output_tokens = %s, llm_calls = %s, cost_usd = %s
                where id = %s""",
            (len(clients), sum(d.type == "sale" for d in clients),
             Jsonb(summary) if summary is not None else None, asr_seconds,
             llm.usage.input_tokens, llm.usage.output_tokens, llm.usage.calls, cost.total_usd,
             recording_id),
        )


def run_pipeline(db: psycopg.Connection, recording_id: uuid.UUID, tmp: Path) -> str:
    """Разобрать смену. Возвращает строку под статусом «Готово»: пустой отчёт
    должен объяснять себя сам — нет метрик, ничего не сработало, ошибки."""
    settings = get_settings()

    def progress(detail: str) -> None:
        db.execute(
            "update public.audio_recordings set status_detail = %s where id = %s", (detail, recording_id)
        )

    rec = db.execute(
        "select date, full_rerun, asr_seconds from public.audio_recordings where id = %s", (recording_id,)
    ).fetchone()
    if not rec:
        raise PipelineError("смена удалена")

    llm = LlmClient()
    asr = None if rec["full_rerun"] else _saved_words(db, recording_id)
    reused = asr is not None
    asr_seconds = 0.0
    if not reused:
        asr, asr_seconds = _transcribe(db, recording_id, tmp, progress)
    if asr is None:
        db.execute(
            "update public.audio_recordings set speech_duration_s = 0 where id = %s", (recording_id,)
        )
        _save(db, recording_id, [], None, 0.0, llm)
        return "речь в записи не найдена — проверьте микрофон и уровень сигнала в приложении"
    turns = words_to_turns(asr.words)
    if not turns:
        _save(db, recording_id, [], None, asr_seconds, llm)
        return "распознавание не вернуло ни одного слова"

    rec = db.execute(
        "select date, total_duration_s, speech_duration_s from public.audio_recordings where id = %s",
        (recording_id,),
    ).fetchone()

    # Деление на разговоры — по блокам.
    blocks = split_into_blocks(turns, settings.conversation_gap_s, settings.llm_stage1_block_chars)
    found: list[dict] = []
    for i, block in enumerate(blocks, start=1):
        progress(f"деление на разговоры: часть {i} из {len(blocks)}")
        found += llm.segment_dialogs(
            render_transcript(block), PROMPTS["dialog_segmentation"], settings.llm_model_stage1,
            day_duration_s=rec["total_duration_s"],
        )
    found.sort(key=lambda d: d["start_s"])

    dialogs = []
    for meta in found:
        # Реплика относится к разговору, если пересекается с его окном: модель
        # видит только время начала реплик, и её end_s — начало последней.
        window = [t for t in turns if t.start < meta["end_s"] + 1 and t.end > meta["start_s"] - 1]
        start, end = meta["start_s"], meta["end_s"]
        if window:
            start, end = min(start, window[0].start), max(end, max(t.end for t in window))
        personal = meta["type"] not in STORED_TYPES
        dialogs.append(
            DialogResult(start, end, meta["type"], "" if personal else meta["brief"], window)
        )

    metrics = db.execute(
        """select id, name, prompt, scale_max, script_key from public.audio_metrics
            where active order by position, created_at"""
    ).fetchall()
    script = db.execute("select fields from public.audio_script where id").fetchone()
    count = _evaluate(
        llm, dialogs, [with_rules(m) for m in metrics], progress, knowledge(script and script["fields"])
    )

    names = {m["id"]: m for m in metrics}
    analyses = []
    for d in dialogs:
        verdicts = {
            names[mid]["name"]: {"score": r["score"], "scale": names[mid]["scale_max"], "bad": r["bad"]}
            for mid, r in d.evaluations if r["applicable"]
        }
        if verdicts:
            analyses.append({"start_s": d.start_s, "type": d.type, "metrics": verdicts})

    summary = None
    if analyses:
        progress("итоги смены")
        clients = [d for d in dialogs if d.type in ANALYZABLE_TYPES]
        sales = sum(d.type == "sale" for d in clients)
        stats = {
            "date": str(rec["date"]),
            "dialogs_total": len(clients),
            "sales_count": sales,
            "conversion": round(sales / len(clients), 3) if clients else None,
            "speech_duration_s": rec["speech_duration_s"],
        }
        # Главное — разборы разговоров: без итогов отчёт всё равно нужен.
        try:
            summary = llm.summarize_day(
                analyses, stats, PROMPTS["daily_summary"], settings.llm_model_stage1
            )
        except Exception as e:  # noqa: BLE001
            logger.warning("daily summary failed: %s", e)
            summary = {"error": "Итоги составить не удалось — нажмите «Пересчитать»"}

    _save(db, recording_id, dialogs, summary, asr_seconds, llm)

    parts = [f"разговоров: {len(dialogs)}"]
    if not metrics:
        parts.append("скрипт для ИИ не заполнен — заполните его и нажмите «Пересчитать»")
    else:
        parts.append(f"метрик: {len(metrics)}")
        parts.append(f"сработало оценок: {count['applicable']} из {count['done']}")
    if count["failed"]:
        parts.append(f"ошибок оценки: {count['failed']}")
    skipped = [f"{label} {count[key]}"
               for key, label in (("service", "сервисных"), ("short", "коротких")) if count[key]]
    if skipped:
        parts.append("без оценки: " + ", ".join(skipped))
    if reused:
        parts.append("расшифровка взята с прошлого разбора")
    return ", ".join(parts)
