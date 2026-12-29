"""Настройки сервиса — переменные окружения (README.md)."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # База портала, роль audio_worker (db/migrations/2026-12-28_zzzz_audio_analytics.sql).
    audio_database_url: str = ""
    # Адрес самого сервиса: портал узнаёт его отсюда.
    public_url: str = "https://audio.base40.fit"
    # Фото сотрудников портала: публичный бакет, путь — trainers.photo_url.
    staff_photo_base_url: str = "https://api.base40.fit/storage/v1/object/public/trainer-photos"
    # Откуда портал обращается к сервису из браузера (через запятую).
    cors_origins: str = "https://admin.base40.fit"

    # Хранилище записей и сборок — Cloudflare R2.
    s3_endpoint_url: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_bucket: str = "audio-analytics"
    s3_region: str = "auto"
    presigned_url_ttl_s: int = 3600

    elevenlabs_api_key: str = ""
    elevenlabs_model_id: str = "scribe_v3"

    anthropic_api_key: str = ""
    # Этап 1 — деление смены на разговоры и итоги, этап 2 — оценка по метрикам.
    # Окажутся оценки слабыми — достаточно взять модель сильнее на этапе 2.
    llm_model_stage1: str = "claude-haiku-5-5"
    llm_model_stage2: str = "claude-haiku-5-5"
    # Лимит общий на размышления модели и ответ: слишком малый даёт пустой ответ.
    llm_max_tokens: int = 16000
    # Смена уходит в модель блоками: режется только по паузам длиннее
    # conversation_gap_s. 40 000 знаков — порядка 15–25 тыс. токенов.
    llm_stage1_block_chars: int = 40_000
    # Инструкции метрик в одном запросе: у Haiku 5.5 запрос длиннее 100 тыс.
    # токенов стоит в пять раз дороже.
    llm_metrics_batch_chars: int = 60_000
    # Разговор короче этого числа реплик по метрикам не оценивается.
    llm_min_dialog_turns: int = 4
    # Оценивать и сервисные разговоры (перенос, оплата, расписание).
    llm_metrics_on_service: bool = False

    # Тарифы для «Стоимости разбора», USD. Час распознавания — из тарифа
    # ElevenLabs; цены моделей Claude — в pipeline/cost.py, эти две — для
    # модели, которой там нет.
    price_asr_per_hour_usd: float = 0.20
    price_llm_input_per_mtok_usd: float = 2.00
    price_llm_output_per_mtok_usd: float = 10.00

    vad_threshold: float = 0.5
    vad_min_speech_ms: int = 250
    vad_min_silence_ms: int = 500
    # Пауза длиннее этой (секунды) разделяет разговоры.
    conversation_gap_s: float = 30.0

    # Файл с расшифровкой для «Пересчитать» хранится дольше звука (60 дней —
    # правило бакета); текст и оценки в базе — без срока.
    transcript_keep_days: int = 180

    # База прежнего сервиса — только на время переноса истории (import_legacy.py).
    legacy_database_url: str = ""

    def cors_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    def missing(self) -> list[str]:
        """Чего не хватает для работы — показывает портал в настройках раздела."""
        needed = {
            "S3_ENDPOINT_URL": self.s3_endpoint_url,
            "S3_ACCESS_KEY_ID": self.s3_access_key_id,
            "S3_SECRET_ACCESS_KEY": self.s3_secret_access_key,
            "ELEVENLABS_API_KEY": self.elevenlabs_api_key,
            "ANTHROPIC_API_KEY": self.anthropic_api_key,
        }
        return [f"Не задана переменная {name}" for name, value in needed.items() if not value]


@lru_cache
def get_settings() -> Settings:
    return Settings()
