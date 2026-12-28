"""Перенос истории прежнего сервиса «Аудиоаналитика» в портал.

    python -m app.import_legacy                       — показать, что перенесётся
    python -m app.import_legacy --apply               — перенести
    python -m app.import_legacy --studio "Ваке=Lady Stretch Vake" --person "Аня=Анна Иванова"

LEGACY_DATABASE_URL — прежняя база (только читается). Файлы не трогаем: бакет
R2 тот же, номера смен сохраняются. Повторный запуск не задваивает: уже
перенесённая смена пропускается. Сборки приложения не переносятся — они
обращаются к старому адресу.
"""
import argparse
import re
import sys

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from .config import get_settings
from .db import connect
from .pipeline.llm import PROMPTS


def words(name: str) -> frozenset[str]:
    """Имя без порядка слов и регистра: «Иванова Анна» = «Анна  иванова»."""
    return frozenset(re.findall(r"\w+", (name or "").lower().replace("ё", "е")))


def match(old: list[dict], new: list[dict], manual: dict[str, str]) -> tuple[dict, list[str]]:
    """Кто кому соответствует: вручную, по тому же набору слов или единственное
    имя, где один набор входит в другой. Неоднозначное — не угадываем."""
    result, unknown = {}, []
    for item in old:
        wanted = manual.get(item["name"], item["name"])
        exact = [n for n in new if words(n["name"]) == words(wanted)]
        loose = [n for n in new if words(wanted) and words(n["name"])
                 and (words(wanted) <= words(n["name"]) or words(n["name"]) <= words(wanted))]
        found = exact if len(exact) == 1 else loose if not exact and len(loose) == 1 else []
        if found:
            result[item["id"]] = found[0]
        else:
            unknown.append(item["name"])
    return result, unknown


def pairs(values: list[str]) -> dict[str, str]:
    result = {}
    for value in values:
        old, sep, new = value.partition("=")
        if not sep or not old.strip() or not new.strip():
            sys.exit(f"Ожидается «прежнее имя=имя в портале», а не «{value}»")
        result[old.strip()] = new.strip()
    return result


def copy_recording(old, new, rec: dict, studio: dict, person: dict | None) -> bool:
    """Одна смена со всем разбором — одной транзакцией."""
    rid = rec["id"]
    status = rec["status"] if rec["status"] in ("recording", "uploaded", "done", "error") else "uploaded"
    day = old.execute("select * from metrics_daily where day_recording_id = %s", (rid,)).fetchone() or {}
    with new.transaction(), new.cursor() as cur:
        cur.execute(
            """insert into public.audio_recordings (id, studio_id, trainer_id, trainer_name, date, status,
                 status_detail, status_changed_at, audio_key, total_duration_s, speech_duration_s, created_at,
                 dialogs_total, sales_count, summary, asr_seconds, llm_input_tokens, llm_output_tokens,
                 llm_calls, cost_usd)
               values (%s, %s, %s, %s, %s, %s, %s, coalesce(%s, %s), %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
               on conflict (id) do nothing returning id""",
            (rid, studio["id"], person["id"] if person else None,
             person["name"] if person else rec["employee_name"] or "", rec["date"], status,
             # Прежняя строка кончалась стоимостью — теперь её видит только управляющий.
             re.sub(r",? ?стоимость: \$[\d.]+", "", rec["status_detail"] or "")[:1000],
             rec["status_changed_at"], rec["created_at"], rec["raw_audio_uri"], rec["total_duration_s"],
             rec["speech_duration_s"], rec["created_at"], day.get("dialogs_total") or 0,
             day.get("sales_count") or 0,
             Jsonb(day["summary_json"]) if day.get("summary_json") is not None else None,
             rec["asr_seconds"], rec["llm_input_tokens"] or 0, rec["llm_output_tokens"] or 0,
             rec["llm_calls"] or 0, rec["cost_usd"]),
        )
        if not cur.fetchone():
            return False

        def rows(sql: str) -> list[dict]:
            return old.execute(sql, (rid,)).fetchall()

        cur.executemany(
            """insert into public.audio_segments (recording_id, idx, key, uploaded_at)
               values (%s, %s, %s, %s) on conflict do nothing""",
            [(rid, r["idx"], r["audio_uri"], r["uploaded_at"])
             for r in rows("select * from segments where day_recording_id = %s")])
        cur.executemany(
            """insert into public.audio_transcripts (recording_id, provider, language, key, text, created_at)
               values (%s, %s, %s, %s, %s, %s) on conflict do nothing""",
            [(rid, r["asr_provider"], r["language_hint"], r["raw_json_uri"], r["text"], r["created_at"])
             for r in rows("select * from transcripts where day_recording_id = %s order by created_at desc limit 1")])
        cur.executemany(
            "insert into public.audio_dialogs (id, recording_id, start_s, end_s, type, brief) values (%s, %s, %s, %s, %s, %s)",
            [(r["id"], rid, r["start_s"], r["end_s"], r["type"], r["brief"] or "")
             for r in rows("select * from dialogs where day_recording_id = %s")])
        cur.executemany(
            """insert into public.audio_turns (dialog_id, speaker, is_manager, start_s, end_s, text)
               values (%s, %s, %s, %s, %s, %s)""",
            [(r["dialog_id"], r["speaker_label"], r["is_manager"], r["start_s"], r["end_s"], r["text"])
             for r in rows("""select t.* from dialog_turns t join dialogs d on d.id = t.dialog_id
                               where d.day_recording_id = %s order by t.start_s""")])
        cur.executemany(
            """insert into public.audio_evaluations
                 (dialog_id, metric_id, recording_id, applicable, score, good, bad, comment)
               values (%s, %s, %s, %s, %s, %s, %s, %s) on conflict do nothing""",
            [(r["dialog_id"], r["metric_id"], rid, r["applicable"], r["score"], Jsonb(r["good_json"] or []),
              Jsonb(r["bad_json"] or []), r["comment"] or "")
             for r in rows("select * from metric_evaluations where day_recording_id = %s")])
        cur.executemany(
            """insert into public.audio_feedback (id, recording_id, dialog_id, dialog_start_s, metric_id,
                 author_name, subject_name, agree, comment, created_at)
               values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            [(r["id"], rid, r["dialog_id"], r["start_s"], r["metric_id"], r["author_name"], r["subject_name"],
              r["agree"], (r["comment"] or "")[:2000], r["created_at"])
             for r in rows("""select f.*, d.start_s from dialog_feedback f join dialogs d on d.id = f.dialog_id
                               where f.day_recording_id = %s""")])
    return True


def copy_agreements(old, new, people: dict) -> int:
    """После всех смен: итог договорённости ссылается на более позднюю смену."""
    done = 0
    for r in old.execute("select * from agreements order by created_at").fetchall():
        person = people.get(r["employee_id"])
        done += new.execute(
            """insert into public.audio_agreements (id, recording_id, trainer_id, trainer_name, day_date, dialog_id,
                 dialog_start_s, text, status, resolved_at, resolved_by_name, resolved_recording_id,
                 created_by_name, created_at)
               select %(id)s, r.id, %(person)s, %(name)s, %(day_date)s,
                      (select id from public.audio_dialogs where id = %(dialog_id)s), %(dialog_start_s)s,
                      left(%(text)s, 2000), %(status)s, %(resolved_at)s, %(resolved_by_name)s,
                      (select id from public.audio_recordings where id = %(resolved_day_recording_id)s),
                      %(created_by_name)s, %(created_at)s
                 from public.audio_recordings r where r.id = %(day_recording_id)s
               on conflict (id) do nothing""",
            {**r, "person": person["id"] if person else None,
             "name": person["name"] if person else r["employee_name"] or ""},
        ).rowcount
    return done


def main(argv: list[str] | None = None) -> None:
    args = argparse.ArgumentParser(description="Перенос истории прежней «Аудиоаналитики»")
    args.add_argument("--apply", action="store_true", help="записать (без него — только показать)")
    args.add_argument("--studio", action="append", default=[], metavar="ПРЕЖНЯЯ=КЛУБ")
    args.add_argument("--person", action="append", default=[], metavar="ПРЕЖНЕЕ=СОТРУДНИК")
    opts = args.parse_args(argv)
    url = re.sub(r"^postgresql\+\w+://", "postgresql://", get_settings().legacy_database_url)
    if not url:
        sys.exit("Не задана переменная LEGACY_DATABASE_URL")

    with psycopg.connect(url, row_factory=dict_row) as old, connect() as new:
        old.read_only = True
        studios, no_studio = match(
            old.execute("select id, name from locations order by name").fetchall(),
            new.execute("select id, name from public.audio_app_studios()").fetchall(), pairs(opts.studio))
        people, no_person = match(
            old.execute("select id, full_name as name from employees order by full_name").fetchall(),
            new.execute("select id, full_name as name from public.audio_app_staff()").fetchall(), pairs(opts.person))
        recs = old.execute(
            """select r.*, l.name as location_name, e.full_name as employee_name from day_recordings r
                 join locations l on l.id = r.location_id left join employees e on e.id = r.employee_id
                order by r.date, r.created_at""").fetchall()
        metrics = old.execute("select * from analysis_metrics order by position").fetchall()

        for title, table, unknown in (("Точки", studios, no_studio), ("Менеджеры", people, no_person)):
            print(f"{title}: сопоставлено {len(table)}")
            for item in table.values():
                print(f"  → {item['name']}")
            for name in unknown:
                print(f"  ✗ «{name}» — пары в портале нет")
        lost = [r for r in recs if r["location_id"] not in studios]
        print(f"Смен: {len(recs)}, метрик: {len(metrics)}")
        if lost:
            print(f"Смен на точках без пары: {len(lost)} — укажите --studio \"прежняя=клуб в портале\"")
        for r in old.execute("select key, content from prompt_templates where active").fetchall():
            if r["key"] in PROMPTS and r["content"].strip() != PROMPTS[r["key"]].strip():
                print(f"Внимание: промпт «{r['key']}» меняли — в портале действует стандартный")

        if not opts.apply:
            print("Это проверка, ничего не записано. Перенести — с ключом --apply")
            return
        if lost:
            sys.exit("Не перенесено: сначала сопоставьте все точки")

        for old_id, studio in studios.items():
            new.execute(
                """insert into public.audio_studio_aliases (legacy_id, studio_id) values (%s, %s)
                   on conflict (legacy_id) do update set studio_id = excluded.studio_id""", (old_id, studio["id"]))
        for m in metrics:
            new.execute(
                """insert into public.audio_metrics (id, name, prompt, scale_max, active, position, created_at)
                   values (%s, %s, %s, %s, %s, %s, %s) on conflict (id) do nothing""",
                (m["id"], m["name"], m["prompt"], m["scale_max"], m["active"], m["position"], m["created_at"]))
        added = sum(copy_recording(old, new, r, studios[r["location_id"]], people.get(r["employee_id"])) for r in recs)
        agreements = copy_agreements(old, new, people)
        print(f"Перенесено смен: {added}, уже были: {len(recs) - added}, договорённостей: {agreements}")


if __name__ == "__main__":
    main()
