"""HTTP сервиса «Аудиоаналитика».

Приложение записи: `/api/recordings/*` и `/api/app/update/*` — ключ приложения
в X-App-Key и клуб в X-Location-Id (пути и ответы — как у прежнего сервиса).
Портал: `/api/audio/{пропуск}` и `/api/releases/{пропуск}` — пропуск выдаёт
база (audio_ticket) после проверки прав, действует один раз. Всё остальное
портал берёт прямо из базы.
"""
import logging
import re
import uuid
from contextlib import asynccontextmanager
from datetime import date
from urllib.parse import quote

import psycopg
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Path, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import storage
from .config import get_settings
from .db import make_pool, sha256
from .releases import PLATFORM_FILES, VERSION_RE, version_from_archive, version_from_name, version_key
from .worker import Worker

logger = logging.getLogger(__name__)

# Часть записи — пара минут звука в Opus; сборка приложения — десятки мегабайт.
MAX_SEGMENT_MB = 50
MAX_RELEASE_MB = 300


@asynccontextmanager
async def lifespan(app: FastAPI):
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    app.state.pool = make_pool()
    app.state.pool.open()
    worker = Worker()
    worker.start()
    yield
    worker.shutdown()
    app.state.pool.close()


app = FastAPI(title="Аудиоаналитика", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list(),
    allow_methods=["GET", "POST"],
)


def get_db(request: Request):
    with request.app.state.pool.connection() as db:
        yield db


@app.get("/health")
def health(db: psycopg.Connection = Depends(get_db)):
    db.execute("select 1")
    return {"ok": True}


# --- Приложение записи -------------------------------------------------------


def require_app(x_app_key: str = Header(default=""), db: psycopg.Connection = Depends(get_db)) -> None:
    row = db.execute("select app_key_hash from public.audio_settings where id").fetchone()
    if not x_app_key or not row or row["app_key_hash"] != sha256(x_app_key):
        raise HTTPException(401, "Ключ приложения не подходит")


def require_studio(
    _: None = Depends(require_app),
    x_location_id: str = Header(default=""),
    db: psycopg.Connection = Depends(get_db),
) -> uuid.UUID:
    try:
        studio = uuid.UUID(x_location_id)
    except ValueError:
        raise HTTPException(400, "Не выбрана точка продажи") from None
    row = db.execute(
        """select id from public.audio_app_studios()
            where id = coalesce((select studio_id from public.audio_studio_aliases where legacy_id = %(id)s), %(id)s)""",
        {"id": studio},
    ).fetchone()
    if not row:
        raise HTTPException(404, "Точка продажи не найдена или закрыта")
    return row["id"]


@app.get("/api/recordings/locations")
def locations(_: None = Depends(require_app), db: psycopg.Connection = Depends(get_db)):
    return db.execute("select id, name, address from public.audio_app_studios()").fetchall()


@app.get("/api/recordings/employees")
def employees(_: uuid.UUID = Depends(require_studio), db: psycopg.Connection = Depends(get_db)):
    """Администраторы всех клубов: сегодня человек на одной точке, завтра
    подменяет на другой."""
    # photo_url — через jsonb: сервис и миграция выкатываются независимо, без
    # колонки список отдаётся как раньше, просто без фото.
    people = db.execute(
        """select id, studio_id as location_id, full_name, role, true as active,
                  to_jsonb(s) ->> 'photo_url' as photo_url
             from public.audio_app_staff() s"""
    ).fetchall()
    for p in people:
        p["photo_url"] = photo_link(p["photo_url"])
    return people


def photo_link(value: str | None) -> str:
    """В базе — путь в бакете или, у старых записей, полный адрес."""
    if not value:
        return ""
    if value.startswith(("https://", "http://")):
        return value
    return f"{get_settings().staff_photo_base_url}/{quote(value)}"


RECORDING = """select id, studio_id as location_id, trainer_id as employee_id, trainer_name as employee_name,
                      date, status, status_detail, created_at
                 from public.audio_recordings where id = %s"""


class StartIn(BaseModel):
    date: date
    employee_id: uuid.UUID | None = None


@app.post("/api/recordings/start")
def start(body: StartIn, studio: uuid.UUID = Depends(require_studio), db: psycopg.Connection = Depends(get_db)):
    """Продолжить незакрытую смену точки за этот день (приложение перезапустили)
    или начать новую. Завершённая смена не трогается."""
    name = ""
    if body.employee_id:
        person = db.execute(
            "select full_name from public.audio_app_staff() where id = %s", (body.employee_id,)
        ).fetchone()
        if not person:
            raise HTTPException(404, "Сотрудник не найден — выберите его в списке заново")
        name = person["full_name"]
    with db.transaction():
        # Повторное нажатие, пока первое ещё в пути, не заводит вторую смену.
        db.execute("select pg_advisory_xact_lock(hashtextextended(%s, 0))", (f"audio-start-{studio}",))
        row = db.execute(
            """select id from public.audio_recordings
                where studio_id = %s and date = %s and status = 'recording'
                order by created_at desc limit 1""",
            (studio, body.date),
        ).fetchone()
        if not row:
            row = db.execute(
                """insert into public.audio_recordings (studio_id, date, trainer_id, trainer_name)
                   values (%s, %s, %s, %s) returning id""",
                (studio, body.date, body.employee_id, name),
            ).fetchone()
        elif body.employee_id:
            db.execute(
                "update public.audio_recordings set trainer_id = %s, trainer_name = %s where id = %s",
                (body.employee_id, name, row["id"]),
            )
        return db.execute(RECORDING, (row["id"],)).fetchone()


def own_recording(db: psycopg.Connection, recording_id: uuid.UUID, studio: uuid.UUID) -> dict:
    rec = db.execute(RECORDING, (recording_id,)).fetchone()
    if not rec or rec["location_id"] != studio:
        raise HTTPException(404, "Смена не найдена")
    return rec


@app.put("/api/recordings/{recording_id}/segments/{idx}")
def upload_segment(
    recording_id: uuid.UUID,
    file: UploadFile,
    idx: int = Path(ge=0, le=99999),
    studio: uuid.UUID = Depends(require_studio),
    db: psycopg.Connection = Depends(get_db),
):
    """Часть записи. Повтор той же части заменяет файл. 409 — смену уже
    закрыли из портала: приложение убирает остаток в архив."""
    rec = own_recording(db, recording_id, studio)
    if rec["status"] not in ("recording", "uploaded"):
        raise HTTPException(409, f"Смена уже закрыта, статус «{rec['status']}»")
    data = file.file.read(MAX_SEGMENT_MB * 1024 * 1024 + 1)
    if not data:
        raise HTTPException(400, "Пустой файл")
    if len(data) > MAX_SEGMENT_MB * 1024 * 1024:
        raise HTTPException(413, f"Часть записи больше {MAX_SEGMENT_MB} МБ")
    key = storage.segment_key(str(recording_id), idx)
    storage.upload_bytes(key, data, content_type="audio/ogg")
    db.execute(
        """insert into public.audio_segments (recording_id, idx, key) values (%s, %s, %s)
           on conflict (recording_id, idx) do update set uploaded_at = now()""",
        (recording_id, idx, key),
    )
    return {"id": str(recording_id), "idx": idx}


class FinishIn(BaseModel):
    total_segments: int = Field(ge=0)


@app.post("/api/recordings/{recording_id}/finish")
def finish(
    recording_id: uuid.UUID,
    body: FinishIn,
    studio: uuid.UUID = Depends(require_studio),
    db: psycopg.Connection = Depends(get_db),
):
    """Смена закрыта. Разбор не запускается: его стоимость решает человек в портале."""
    rec = own_recording(db, recording_id, studio)
    if rec["status"] == "uploaded":
        return rec
    if rec["status"] != "recording":
        raise HTTPException(409, f"Смена уже закрыта, статус «{rec['status']}»")
    count = db.execute(
        "select count(*) as n from public.audio_segments where recording_id = %s", (recording_id,)
    ).fetchone()["n"]
    if count < body.total_segments:
        # Не 409: по нему приложение решает, что смена закрыта, и прячет остаток.
        raise HTTPException(425, f"Загружено частей: {count} из {body.total_segments}")
    db.execute(
        """update public.audio_recordings set status = 'uploaded',
                  status_detail = 'запись завершена, ждёт запуска разбора'
            where id = %s and status = 'recording'""",
        (recording_id,),
    )
    return db.execute(RECORDING, (recording_id,)).fetchone()


@app.get("/api/app/update/{platform}/{arch}/{current_version}")
def check_update(
    platform: str,
    arch: str,  # под macOS сборка одна на Intel и Apple Silicon
    current_version: str,
    _: None = Depends(require_app),
    db: psycopg.Connection = Depends(get_db),
):
    """Апдейтеру Tauri: 204 — обновлять нечего, 200 — манифест (имена полей его)."""
    rows = db.execute(
        "select version, notes, key, signature, created_at from public.audio_releases where platform = %s and published",
        (platform,),
    ).fetchall()
    latest = max(rows, key=lambda r: version_key(r["version"]), default=None)
    if not latest or version_key(latest["version"]) <= version_key(current_version):
        return Response(status_code=204)
    return {
        "version": latest["version"],
        "notes": latest["notes"],
        "pub_date": latest["created_at"].isoformat(),
        "url": storage.presigned_get_url(latest["key"]),
        "signature": latest["signature"],
    }


# --- Портал ------------------------------------------------------------------


def use_ticket(db: psycopg.Connection, ticket: str, kind: str) -> dict:
    row = db.execute(
        """delete from public.audio_tickets where token_hash = %s and kind = %s and expires_at > now()
           returning recording_id, user_name""",
        (sha256(ticket), kind),
    ).fetchone()
    if not row:
        raise HTTPException(401, "Ссылка устарела — обновите страницу")
    return row


@app.get("/api/audio/{ticket}")
def audio_url(ticket: str, db: psycopg.Connection = Depends(get_db)):
    """Временная ссылка на запись смены."""
    recording_id = use_ticket(db, ticket, "audio")["recording_id"]
    row = db.execute(
        "select audio_key from public.audio_recordings where id = %s", (recording_id,)
    ).fetchone()
    if not row or not row["audio_key"] or not storage.exists(row["audio_key"]):
        db.execute("update public.audio_recordings set audio_key = null where id = %s", (recording_id,))
        raise HTTPException(410, "Звука уже нет: записи стираются по сроку хранения")
    return {"url": storage.presigned_get_url(row["audio_key"]), "ttl_s": get_settings().presigned_url_ttl_s}


@app.post("/api/releases/{ticket}", status_code=201)
def upload_release(
    ticket: str,
    archive: UploadFile = File(...),
    signature: UploadFile = File(...),
    platform: str = Form(...),
    version: str = Form(default=""),
    notes: str = Form(default=""),
    db: psycopg.Connection = Depends(get_db),
):
    user = use_ticket(db, ticket, "release")
    if platform not in PLATFORM_FILES:
        raise HTTPException(400, "Неизвестная система")
    if not archive.size:
        raise HTTPException(400, "Пустой файл сборки")
    if archive.size > MAX_RELEASE_MB * 1024 * 1024:
        raise HTTPException(413, f"Сборка больше {MAX_RELEASE_MB} МБ")
    sign = signature.file.read(20_000).decode("utf-8", "ignore").strip()
    if not re.fullmatch(r"[A-Za-z0-9+/=\s]{100,}", sign):
        raise HTTPException(400, "Это не подпись: нужен файл .sig, который лежит рядом со сборкой")

    if platform == "darwin":
        resolved = version_from_archive(archive.file) or version.strip()
    else:
        archive.file.seek(0)
        if archive.file.read(2) != b"MZ":
            raise HTTPException(400, "Для Windows нужен установщик …-setup.exe")
        resolved = version_from_name(archive.filename or "") or version.strip()
    if not VERSION_RE.match(str(resolved)):
        raise HTTPException(400, "Не удалось определить версию сборки — укажите её в виде 1.2.3")
    if db.execute(
        "select 1 from public.audio_releases where platform = %s and version = %s", (platform, resolved)
    ).fetchone():
        raise HTTPException(409, f"Версия {resolved} уже выложена. Поднимите номер версии и соберите заново")

    release_id = uuid.uuid4()
    name, content_type = PLATFORM_FILES[platform]
    # Свой путь у каждой загрузки: стирание удалённой сборки не заденет новую.
    key = f"app-releases/{platform}/{resolved}/{release_id}/{name}"
    archive.file.seek(0)
    storage.upload_stream(key, archive.file, content_type)
    try:
        db.execute(
            """insert into public.audio_releases (id, platform, version, notes, key, signature, size_bytes, created_by_name)
               values (%s, %s, %s, %s, %s, %s, %s, %s)""",
            (release_id, platform, resolved, notes.strip()[:2000], key, sign, archive.size, user["user_name"]),
        )
    except psycopg.errors.UniqueViolation:
        db.execute("insert into public.audio_file_purge (prefix) values (%s)", (key,))
        raise HTTPException(409, f"Версия {resolved} уже выложена") from None
    return {"id": str(release_id), "version": resolved}
