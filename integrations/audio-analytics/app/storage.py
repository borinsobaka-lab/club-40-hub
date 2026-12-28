"""Хранилище файлов — Cloudflare R2 (совместимо с S3)."""
import re
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from .config import get_settings

# Стираем только то, что сами и положили: пустой или чужой префикс снёс бы бакет.
PURGE_RE = re.compile(r"^(recordings/[0-9a-f-]{36}/|transcripts/[0-9a-f-]{36}\.json|app-releases/(darwin|windows)/.+)$")


@lru_cache
def client():
    s = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=s.s3_endpoint_url or None,
        aws_access_key_id=s.s3_access_key_id or None,
        aws_secret_access_key=s.s3_secret_access_key or None,
        region_name=s.s3_region,
        config=Config(signature_version="s3v4", retries={"max_attempts": 4, "mode": "standard"}),
    )


def bucket() -> str:
    return get_settings().s3_bucket


def segment_key(recording_id: str, idx: int) -> str:
    return f"recordings/{recording_id}/seg_{idx:05d}.opus"


def merged_key(recording_id: str) -> str:
    return f"recordings/{recording_id}/merged.opus"


def transcript_key(recording_id: str) -> str:
    # Не в recordings/: оттуда правило бакета стирает всё через 60 дней.
    return f"transcripts/{recording_id}.json"


def upload_bytes(key: str, data: bytes, content_type: str) -> None:
    client().put_object(Bucket=bucket(), Key=key, Body=data, ContentType=content_type)


def upload_file(key: str, path: str, content_type: str) -> None:
    client().upload_file(path, bucket(), key, ExtraArgs={"ContentType": content_type})


def upload_stream(key: str, stream, content_type: str) -> None:
    client().upload_fileobj(stream, bucket(), key, ExtraArgs={"ContentType": content_type})


def download_file(key: str, path: str) -> None:
    client().download_file(bucket(), key, path)


def get_bytes(key: str) -> bytes:
    return client().get_object(Bucket=bucket(), Key=key)["Body"].read()


def is_missing(error: Exception) -> bool:
    """Файла нет: записи старше срока хранения стирает правило бакета."""
    return isinstance(error, ClientError) and str(
        error.response.get("Error", {}).get("Code")
    ) in ("404", "NoSuchKey", "NotFound")


def exists(key: str) -> bool:
    try:
        client().head_object(Bucket=bucket(), Key=key)
        return True
    except ClientError as e:
        if is_missing(e):
            return False
        raise


def check() -> None:
    client().list_objects_v2(Bucket=bucket(), MaxKeys=1)


def delete_prefix(prefix: str) -> int:
    if not PURGE_RE.match(prefix):
        raise ValueError(f"нельзя стирать «{prefix}»")
    deleted = 0
    while True:
        page = client().list_objects_v2(Bucket=bucket(), Prefix=prefix)
        keys = [{"Key": item["Key"]} for item in page.get("Contents", [])]
        if not keys:
            return deleted
        result = client().delete_objects(Bucket=bucket(), Delete={"Objects": keys, "Quiet": True})
        if result.get("Errors"):
            raise RuntimeError(f"не удалось стереть файлы: {result['Errors'][0]}")
        deleted += len(keys)


def presigned_get_url(key: str) -> str:
    return client().generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket(), "Key": key},
        ExpiresIn=get_settings().presigned_url_ttl_s,
    )
