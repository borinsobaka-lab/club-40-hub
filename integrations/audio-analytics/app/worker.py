"""Очередь разбора — статус смены в базе портала.

Смена разбирается отдельным процессом (`python -m app.worker <id>`): память
после двенадцатичасовой записи возвращается системе, а падение разбора не
задевает приём записей. Пока процесс жив, смена отмечается раз в 30 секунд;
пять минут без отметки — разбор потерян, и его берёт тот, кто увидел это первым.
"""
import logging
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

import psycopg

from . import storage
from .config import get_settings
from .db import connect
from .pipeline.run import PipelineError, run_pipeline

logger = logging.getLogger(__name__)

POLL_S = 5
HEARTBEAT_S = 30
MAX_ATTEMPTS = 3

CLAIM = """
update public.audio_recordings
   set status = 'processing', status_detail = 'подготовка звука', heartbeat_at = now(), attempts = attempts + 1
 where id = (select id from public.audio_recordings
              where status = 'queued'
                 or (status = 'processing' and coalesce(heartbeat_at, status_changed_at) < now() - interval '5 minutes')
              order by queued_at nulls first limit 1 for update skip locked)
returning id, attempts"""


def finish(db: psycopg.Connection, recording_id: uuid.UUID, status: str, detail: str) -> None:
    db.execute(
        "update public.audio_recordings set status = %s, status_detail = %s where id = %s and status = 'processing'",
        (status, detail[:1000], recording_id),
    )


def process(recording_id: uuid.UUID) -> int:
    """Тело отдельного процесса."""
    with connect() as db:
        try:
            with tempfile.TemporaryDirectory(prefix="audio_") as tmp:
                detail = run_pipeline(db, recording_id, Path(tmp))
            finish(db, recording_id, "done", detail)
            return 0
        except PipelineError as e:
            finish(db, recording_id, "error", str(e))
        except Exception as e:
            logger.exception("recording %s failed", recording_id)
            finish(db, recording_id, "error", f"{type(e).__name__}: {e}")
        return 1


class Worker:
    def __init__(self) -> None:
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self._loop, name="audio-worker", daemon=True)
        self._checked_at = 0.0
        self._problems: list[str] = []
        self._seen_at = 0.0

    def start(self) -> None:
        self.thread.start()

    def shutdown(self) -> None:
        self.stop.set()
        self.thread.join(timeout=8)

    def _loop(self) -> None:
        while not self.stop.is_set():
            try:
                with connect() as db:
                    while not self.stop.is_set():
                        self.tick(db)
                        self.stop.wait(POLL_S)
            except Exception:  # noqa: BLE001 — база перезапускается: подождать и подключиться снова
                logger.exception("worker loop")
                self.stop.wait(15)

    def tick(self, db: psycopg.Connection) -> None:
        self.report(db)
        self.purge(db)
        # Без ключей разбор упал бы у каждой смены: пусть ждут в очереди.
        if get_settings().missing():
            return
        job = db.execute(CLAIM).fetchone()
        if not job:
            return
        if job["attempts"] > MAX_ATTEMPTS:
            finish(db, job["id"], "error",
                   "разбор трижды прерывался — возможно, серверу не хватает памяти")
            return
        self.run(db, job["id"])

    def run(self, db: psycopg.Connection, recording_id: uuid.UUID) -> None:
        proc = subprocess.Popen([sys.executable, "-m", "app.worker", str(recording_id)])
        beat = time.monotonic()
        try:
            while proc.poll() is None:
                if self.stop.wait(1):
                    # Выкатка новой версии: смена возвращается в очередь и
                    # попыткой это не считается.
                    proc.kill()
                    proc.wait()
                    db.execute(
                        """update public.audio_recordings
                              set status = 'queued', status_detail = '', attempts = attempts - 1
                            where id = %s and status = 'processing'""",
                        (recording_id,),
                    )
                    return
                if time.monotonic() - beat >= HEARTBEAT_S:
                    beat = time.monotonic()
                    db.execute(
                        "update public.audio_recordings set heartbeat_at = now() where id = %s", (recording_id,)
                    )
                    self.report(db)
        except BaseException:
            # Связь с базой пропала — чужой процесс не должен остаться один.
            proc.kill()
            proc.wait()
            raise
        if proc.returncode not in (0, 1):
            finish(db, recording_id, "error",
                   f"разбор прерван системой (код {proc.returncode}) — возможно, серверу не хватило памяти")

    def report(self, db: psycopg.Connection) -> None:
        """Портал показывает, на связи ли сервис и чего ему не хватает."""
        now = time.monotonic()
        if self._seen_at and now - self._seen_at < HEARTBEAT_S:
            return
        if not self._checked_at or now - self._checked_at > 600:
            problems = get_settings().missing()
            if not any("S3_" in p for p in problems):
                try:
                    storage.check()
                except Exception as e:  # noqa: BLE001
                    logger.warning("storage check: %s", e)
                    problems.append("Хранилище R2 не отвечает — проверьте ключи и имя бакета")
            self._problems, self._checked_at = problems, now
            self.expire_transcripts(db)
        db.execute(
            """update public.audio_settings
                  set service_url = %s, service_seen_at = now(), service_problems = %s where id""",
            (get_settings().public_url.rstrip("/"), self._problems),
        )
        self._seen_at = now

    def expire_transcripts(self, db: psycopg.Connection) -> None:
        """Файлы пересчёта старше срока — в очередь на стирание."""
        db.execute(
            """with old as (
                 update public.audio_transcripts set key = null
                  where key = 'transcripts/' || recording_id || '.json'
                    and created_at < now() - make_interval(days => %s)
                 returning recording_id)
               insert into public.audio_file_purge (prefix)
               select 'transcripts/' || recording_id || '.json' from old""",
            (get_settings().transcript_keep_days,),
        )

    def purge(self, db: psycopg.Connection) -> None:
        """Стереть файлы удалённых смен и сборок."""
        for row in db.execute(
            "select id, prefix, attempts from public.audio_file_purge where next_at <= now() order by id limit 5"
        ).fetchall():
            try:
                storage.delete_prefix(row["prefix"])
                db.execute("delete from public.audio_file_purge where id = %s", (row["id"],))
            except Exception as e:  # noqa: BLE001 — хранилище недоступно: повторим позже
                logger.warning("purge %s: %s", row["prefix"], e)
                db.execute(
                    """update public.audio_file_purge set attempts = attempts + 1, last_error = %s,
                              next_at = now() + make_interval(mins => least(%s, 360)) where id = %s""",
                    (str(e)[:500], 2 ** min(row["attempts"] + 1, 9), row["id"]),
                )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    sys.exit(process(uuid.UUID(sys.argv[1])))
