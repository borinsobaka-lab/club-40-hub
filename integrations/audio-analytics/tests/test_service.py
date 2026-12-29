"""Сервис целиком: приложение записи → база и хранилище → разбор → портал.

Нужна база с полной схемой (db/test/build-schema.sh) —
TEST_SCHEMA_DATABASE_URL; без неё пропускается. Сервис ходит в базу ролью
audio_worker, хранилище — moto, распознавание и модель подменены.
"""
import gzip
import io
import os
import plistlib
import subprocess
import tarfile
import uuid

import httpx
import psycopg
import pytest
from psycopg.rows import dict_row

URL = os.environ.get("TEST_SCHEMA_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_SCHEMA_DATABASE_URL не задан")

KEY = "ak_test"


@pytest.fixture(scope="module")
def s3():
    from moto.server import ThreadedMotoServer

    server = ThreadedMotoServer(port=0, verbose=False)
    server.start()
    host, port = server.get_host_and_port()
    yield f"http://127.0.0.1:{port}"
    server.stop()


@pytest.fixture()
def env(s3, monkeypatch):
    sep = "&" if "?" in URL else "?"
    for name, value in {
        "AUDIO_DATABASE_URL": f"{URL}{sep}options=-c%20role%3Daudio_worker",
        "S3_ENDPOINT_URL": s3, "S3_ACCESS_KEY_ID": "k", "S3_SECRET_ACCESS_KEY": "s",
        "S3_REGION": "us-east-1", "ELEVENLABS_API_KEY": "x", "ANTHROPIC_API_KEY": "x",
        "NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1",
    }.items():
        monkeypatch.setenv(name, value)
    from app import config, storage

    config.get_settings.cache_clear()
    storage.client.cache_clear()
    storage.client().create_bucket(Bucket=storage.bucket())
    yield
    config.get_settings.cache_clear()
    storage.client.cache_clear()


@pytest.fixture()
def world(env):
    """Клуб, администратор, метрика; после теста — убрать за собой."""
    with psycopg.connect(URL, autocommit=True, row_factory=dict_row) as db:
        studio = db.execute(
            "insert into studios (name, format, address) values ('Клуб', 'packages', 'Ваке') returning id"
        ).fetchone()["id"]
        person = db.execute(
            "insert into trainers (full_name, role) values ('Анна', 'admin') returning id"
        ).fetchone()["id"]
        db.execute("insert into trainer_studios (trainer_id, studio_id) values (%s, %s)", (person, studio))
        metric = db.execute(
            "insert into audio_metrics (name, prompt) values ('Продажа', 'Оцени качество продажи') returning id"
        ).fetchone()["id"]
        db.execute(
            "update audio_settings set app_key_hash = encode(sha256(convert_to(%s, 'UTF8')), 'hex')", (KEY,)
        )
        yield {"db": db, "studio": studio, "person": person, "metric": metric}
        db.execute("delete from studios where id = %s", (studio,))
        db.execute("delete from trainers where id = %s", (person,))
        db.execute("delete from audio_metrics where id = %s", (metric,))
        db.execute("update audio_script set fields = '{}'")
        for table in ("audio_file_purge", "audio_releases", "audio_tickets"):
            db.execute(f"delete from {table}")
        db.execute("delete from audio_file_purge")
        db.execute("update audio_settings set app_key_hash = null, service_seen_at = null, service_problems = '{}'")


@pytest.fixture()
def http(world, monkeypatch):
    """Сервис без своей очереди: разбор тест запускает сам."""
    from fastapi.testclient import TestClient

    from app import main

    monkeypatch.setattr(main.Worker, "start", lambda self: None)
    monkeypatch.setattr(main.Worker, "shutdown", lambda self: None)
    with TestClient(main.app) as client:
        yield client


def device(world):
    return {"X-App-Key": KEY, "X-Location-Id": str(world["studio"])}


def tone(path, seconds=4):
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"sine=440:d={seconds}",
         "-c:a", "libopus", "-ac", "1", str(path)], check=True)
    return path.read_bytes()


def ticket(db, kind, recording=None):
    token = uuid.uuid4().hex
    db.execute(
        """insert into audio_tickets (token_hash, kind, recording_id, user_name, expires_at)
           values (encode(sha256(convert_to(%s, 'UTF8')), 'hex'), %s, %s, 'Босс', now() + interval '1 minute')""",
        (token, kind, recording),
    )
    return token


def record(http, world, tmp_path, parts=2):
    head = device(world)
    day = http.post("/api/recordings/start", headers=head,
                    json={"date": "2026-12-01", "employee_id": str(world["person"])})
    assert day.status_code == 200, day.text
    rid = day.json()["id"]
    data = tone(tmp_path / "part.opus")
    for i in range(parts):
        r = http.put(f"/api/recordings/{rid}/segments/{i}", headers=head,
                     files={"file": (f"seg_{i:05d}.opus", data, "audio/ogg")})
        assert r.status_code == 200, r.text
    return rid


def test_app_api(http, world, tmp_path):
    head = device(world)
    assert http.get("/health").json() == {"ok": True}
    assert http.get("/api/recordings/locations").status_code == 401
    assert http.get("/api/recordings/locations", headers={"X-App-Key": "нет".encode()}).status_code == 401
    places = http.get("/api/recordings/locations", headers={"X-App-Key": KEY}).json()
    assert {"id": str(world["studio"]), "name": "Клуб", "address": "Ваке"} in places
    people = http.get("/api/recordings/employees", headers=head).json()
    person = next(p for p in people if p["id"] == str(world["person"]))
    assert person["full_name"] == "Анна" and person["photo_url"] == ""
    world["db"].execute("update trainers set photo_url = 'staff/а b.webp' where id = %s", (world["person"],))
    people = http.get("/api/recordings/employees", headers=head).json()
    assert next(p for p in people if p["id"] == str(world["person"]))["photo_url"].endswith(
        "/trainer-photos/staff/%D0%B0%20b.webp")
    assert http.get("/api/recordings/employees", headers={"X-App-Key": KEY}).status_code == 400

    rid = record(http, world, tmp_path)
    # Приложение перезапустили: та же смена, а не вторая.
    again = http.post("/api/recordings/start", headers=head, json={"date": "2026-12-01"})
    assert again.json()["id"] == rid and again.json()["employee_name"] == "Анна"
    # Точка прежнего сервиса — тот же клуб.
    legacy = uuid.uuid4()
    world["db"].execute("insert into audio_studio_aliases values (%s, %s)", (legacy, world["studio"]))
    old = http.post("/api/recordings/start", headers={"X-App-Key": KEY, "X-Location-Id": str(legacy)},
                    json={"date": "2026-12-01"})
    assert old.json()["id"] == rid

    url = f"/api/recordings/{rid}"
    assert http.put(f"{url}/segments/5", headers=head, files={"file": ("a", b"")}).status_code == 400
    # Не всё загружено — «повторить», а не «смена закрыта» (409).
    assert http.post(f"{url}/finish", headers=head, json={"total_segments": 3}).status_code == 425
    done = http.post(f"{url}/finish", headers=head, json={"total_segments": 2})
    assert done.json()["status"] == "uploaded"
    assert http.post(f"{url}/finish", headers=head, json={"total_segments": 2}).status_code == 200
    world["db"].execute("update audio_recordings set status = 'done' where id = %s", (rid,))
    assert http.post(f"{url}/finish", headers=head, json={"total_segments": 2}).status_code == 409
    assert http.put(f"{url}/segments/3", headers=head, files={"file": ("a", b"x")}).status_code == 409


class FakeAsr:
    calls = 0

    def transcribe(self, path):
        from app.pipeline.asr import AsrResult, Word

        FakeAsr.calls += 1
        lines = [("speaker_0", "Здравствуйте"), ("speaker_1", "Хочу абонемент"),
                 ("speaker_0", "Оформляем"), ("speaker_1", "Да")]
        return AsrResult("elevenlabs", "ru", "…",
                         [Word(text, i * 0.5, i * 0.5 + 0.4, who) for i, (who, text) in enumerate(lines)], {})


def fake_llm(monkeypatch, fail=False):
    from app.pipeline import llm

    def answer(self, prompt, model):
        self.usage.input_tokens += 1000
        self.usage.calls += 1
        self.usage.cost_usd += 0.001
        if fail:
            raise RuntimeError("модель недоступна")
        if "Раздели поток" in prompt:
            return [{"start_s": 1, "end_s": 6, "type": "sale", "brief": "Купила абонемент"},
                    {"start_s": 4.6, "end_s": 6, "type": "irrelevant", "brief": "Личное"}]
        if "МЕТРИКА 1" in prompt:
            return {"evaluations": [{"metric": 1, "applicable": True, "score": 8, "good": ["[00:00:01] поздоровалась"]}]}
        return {"top_deviations": ["Не спросила цель"], "recommendations": [], "highlights": []}

    monkeypatch.setattr(llm.LlmClient, "complete_json", answer)


def test_pipeline_queue_and_audio(http, world, tmp_path, monkeypatch):
    from app import storage, worker
    from app.db import connect
    from app.pipeline import run

    db = world["db"]
    rid = record(http, world, tmp_path)
    db.execute("update audio_recordings set status = 'queued', queued_at = now(), full_rerun = true where id = %s", (rid,))
    monkeypatch.setattr(run, "get_asr", FakeAsr)
    monkeypatch.setattr(run, "find_speech_regions", lambda *a, **k: [(1.0, 2.0), (4.5, 6.5)])
    FakeAsr.calls = 0
    fake_llm(monkeypatch)

    w = worker.Worker()
    monkeypatch.setattr(w, "run", lambda _db, job: worker.process(job))
    with connect() as service:
        w.tick(service)
        row = db.execute("select * from audio_recordings where id = %s", (rid,)).fetchone()
        assert row["status"] == "done", row["status_detail"]
        assert (row["dialogs_total"], row["sales_count"], row["full_rerun"]) == (1, 1, False)
        assert row["speech_duration_s"] == pytest.approx(3.0, abs=0.01)
        assert 7.5 < row["total_duration_s"] < 8.5
        assert row["cost_usd"] == pytest.approx(3 / 3600 * 0.20 + 0.003, abs=1e-5)
        assert row["summary"]["top_deviations"] == ["Не спросила цель"]
        assert "$" not in row["status_detail"]
        dialogs = db.execute(
            "select * from audio_dialogs where recording_id = %s order by start_s", (rid,)).fetchall()
        # Личный разговор — без содержания и реплик.
        assert [(d["type"], d["brief"]) for d in dialogs] == [("sale", "Купила абонемент"), ("irrelevant", "")]
        turns = db.execute("select d.type, t.text from audio_turns t join audio_dialogs d on d.id = t.dialog_id where d.recording_id = %s", (rid,)).fetchall()
        assert turns and {t["type"] for t in turns} == {"sale"}
        assert [d["skip_reason"] for d in dialogs] == [None, "irrelevant"]
        # Файл пересчёта — отдельно от звука, иначе его сотрёт правило бакета.
        assert storage.exists(f"transcripts/{rid}.json")
        settings = db.execute("select * from audio_settings").fetchone()
        assert settings["service_url"] == "https://audio.base40.fit" and settings["service_problems"] == []

        # Пересчёт берёт расшифровку; сорвавшийся — не портит прежний отчёт.
        db.execute("update audio_recordings set status = 'queued', attempts = 0 where id = %s", (rid,))
        fake_llm(monkeypatch, fail=True)
        w.tick(service)
        row = db.execute("select * from audio_recordings where id = %s", (rid,)).fetchone()
        assert row["status"] == "error" and "модель недоступна" in row["status_detail"]
        assert db.execute("select count(*) n from audio_dialogs where recording_id = %s", (rid,)).fetchone()["n"] == 2
        assert FakeAsr.calls == 1

        # Потерянный разбор подхватывается; после трёх попыток — ошибка.
        db.execute("""update audio_recordings set status = 'processing', attempts = 3,
                      heartbeat_at = now() - interval '6 minutes' where id = %s""", (rid,))
        w.tick(service)
        row = db.execute("select * from audio_recordings where id = %s", (rid,)).fetchone()
        assert row["status"] == "error" and "трижды" in row["status_detail"]

        # Пропуск действует один раз.
        token = ticket(db, "audio", rid)
        link = http.get(f"/api/audio/{token}").json()["url"]
        assert httpx.get(link, headers={"Range": "bytes=0-3"}, trust_env=False).content == b"OggS"
        assert http.get(f"/api/audio/{token}").status_code == 401

        # Файл стёрло правило хранения — портал узнаёт об этом.
        storage.client().delete_object(Bucket=storage.bucket(), Key=storage.merged_key(rid))
        assert http.get(f"/api/audio/{ticket(db, 'audio', rid)}").status_code == 410
        assert db.execute("select audio_key from audio_recordings where id = %s", (rid,)).fetchone()["audio_key"] is None

        # Удалили смену — файлы стёрты.
        db.execute("delete from audio_recordings where id = %s", (rid,))
        w.purge(service)
        listing = storage.client().list_objects_v2(Bucket=storage.bucket(), Prefix=f"recordings/{rid}/")
        assert listing["KeyCount"] == 0
        assert not storage.exists(f"transcripts/{rid}.json")


def test_script_reaches_model_and_reasons(http, world, tmp_path, monkeypatch):
    """Скрипт доходит до модели; пустой — причина у разговора; старый файл
    пересчёта стирается, свежий — нет."""
    from app import storage, worker
    from app.db import connect
    from app.pipeline import llm, run

    db = world["db"]
    rid = record(http, world, tmp_path)
    monkeypatch.setattr(run, "get_asr", FakeAsr)
    monkeypatch.setattr(run, "find_speech_regions", lambda *a, **k: [(1.0, 2.0), (4.5, 6.5)])
    fake_llm(monkeypatch)
    answer, prompts = llm.LlmClient.complete_json, []
    monkeypatch.setattr(llm.LlmClient, "complete_json",
                        lambda self, prompt, model: prompts.append(prompt) or answer(self, prompt, model))
    w = worker.Worker()
    monkeypatch.setattr(w, "run", lambda _db, job: worker.process(job))

    def go(service):
        db.execute("update audio_recordings set status = 'queued', attempts = 0, queued_at = now() where id = %s", (rid,))
        w.tick(service)
        row = db.execute("select status, status_detail from audio_recordings where id = %s", (rid,)).fetchone()
        assert row["status"] == "done", row["status_detail"]
        dialogs = db.execute("select skip_reason from audio_dialogs where recording_id = %s order by start_s", (rid,))
        return row["status_detail"], [d["skip_reason"] for d in dialogs]

    with connect() as service:
        db.execute("update audio_metrics set active = false")
        detail, reasons = go(service)
        assert "скрипт для ИИ не заполнен" in detail and reasons[0] == "no_script"

        db.execute("update audio_script set fields = jsonb_build_object('prices', '50 занятий — 990 {₾}')")
        db.execute("""insert into audio_metrics (name, prompt, script_key)
                      values ('Продление абонемента', 'Шаг 1. Напомнить об остатке', 'renewal')
                      on conflict (script_key) where script_key is not null do update set active = true""")
        prompts.clear()
        assert go(service)[1][0] is None
        sent = next(p for p in prompts if "МЕТРИКА 1" in p)
        for part in ("50 занятий — 990 {₾}", "Шаг 1. Напомнить об остатке", "ДЕЙСТВУЮЩЕЙ", "КАК СТАВИТЬ"):
            assert part in sent

        w.expire_transcripts(service)
        w.purge(service)
        assert storage.exists(f"transcripts/{rid}.json")
        db.execute("update audio_transcripts set created_at = now() - interval '181 days' where recording_id = %s", (rid,))
        w.expire_transcripts(service)
        w.purge(service)
        assert not storage.exists(f"transcripts/{rid}.json")
        db.execute("delete from audio_recordings where id = %s", (rid,))
        db.execute("delete from audio_metrics where script_key is not null")


def test_worker_process(world):
    """Настоящий отдельный процесс: ошибка доходит до портала, выкатка
    сервиса возвращает смену в очередь."""
    from app import worker
    from app.db import connect

    db = world["db"]
    rid = db.execute(
        "insert into audio_recordings (studio_id, date, status, queued_at) values (%s, '2026-12-01', 'queued', now()) returning id",
        (world["studio"],),
    ).fetchone()["id"]
    state = lambda: db.execute("select status, status_detail, attempts from audio_recordings where id = %s", (rid,)).fetchone()  # noqa: E731
    with connect() as service:
        w = worker.Worker()
        w.tick(service)
        assert state() == {"status": "error", "status_detail": "в смене нет ни одной части записи", "attempts": 1}
        db.execute("update audio_recordings set status = 'queued', attempts = 0 where id = %s", (rid,))
        w.stop.set()
        w.tick(service)
        assert state() == {"status": "queued", "status_detail": "", "attempts": 0}


def bundle(version):
    buf = io.BytesIO()
    plist = plistlib.dumps({"CFBundleShortVersionString": version})
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        info = tarfile.TarInfo("Audio Recorder.app/Contents/Info.plist")
        info.size = len(plist)
        tar.addfile(info, io.BytesIO(plist))
    return buf.getvalue()


def test_releases(http, world):
    db = world["db"]
    sign = ("sig", b"A" * 200)

    def upload(name, data, platform, sig=sign, **form):
        return http.post(f"/api/releases/{ticket(db, 'release')}", data={"platform": platform, **form},
                         files={"archive": (name, data), "signature": sig})

    assert http.post("/api/releases/чужой", data={"platform": "darwin"},
                     files={"archive": ("a", b"x"), "signature": sign}).status_code == 401
    assert upload("a.tar.gz", bundle("0.9.0"), "darwin", sig=("s", b"<html>")).status_code == 400
    assert upload("a.tar.gz", gzip.compress(b"empty"), "darwin").status_code == 400
    for version in ("0.9.0", "0.10.0"):
        r = upload("a.tar.gz", bundle(version), "darwin", version="9.9.9")
        assert r.status_code == 201 and r.json()["version"] == version, r.text
    assert upload("a.tar.gz", bundle("0.9.0"), "darwin").status_code == 409
    assert upload("a.app.tar.gz", b"PK..", "windows").status_code == 400
    exe = upload("Audio Recorder_0.4.1_x64-setup.exe", b"MZ" + b"0" * 50, "windows")
    assert exe.json()["version"] == "0.4.1"

    head = {"X-App-Key": KEY}
    assert http.get("/api/app/update/darwin/aarch64/0.9.0").status_code == 401
    latest = http.get("/api/app/update/darwin/aarch64/0.9.0", headers=head).json()
    assert latest["version"] == "0.10.0" and latest["signature"] == "A" * 200
    assert httpx.get(latest["url"], trust_env=False).content[:2] == b"\x1f\x8b"
    assert http.get("/api/app/update/darwin/x86_64/0.10.0", headers=head).status_code == 204
    db.execute("update audio_releases set published = false where version = '0.10.0'")
    assert http.get("/api/app/update/darwin/x86_64/0.9.0", headers=head).status_code == 204


def test_purge_refuses_foreign_prefixes(env):
    from app import storage

    for prefix in ("", "recordings/", "recordings/x/", "app-releases/", "other/file"):
        with pytest.raises(ValueError):
            storage.delete_prefix(prefix)
