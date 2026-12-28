"""Подключение к базе портала. Роль audio_worker видит только таблицы audio_*."""
import hashlib

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import get_settings


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def connect() -> psycopg.Connection:
    """Отдельное соединение: каждый запрос — сразу в базе, транзакции — явные."""
    return psycopg.connect(get_settings().audio_database_url, autocommit=True, row_factory=dict_row)


def make_pool() -> ConnectionPool:
    # check: соединение, оборванное перезапуском базы, заменяется, а не отдаёт ошибку.
    return ConnectionPool(
        get_settings().audio_database_url,
        min_size=1,
        max_size=8,
        kwargs={"autocommit": True, "row_factory": dict_row},
        check=ConnectionPool.check_connection,
        open=False,
    )
