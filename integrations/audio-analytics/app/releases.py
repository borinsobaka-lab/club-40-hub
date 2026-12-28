"""Сборки приложения записи: версия и файлы для автообновления.

Безопасность держится не на сервере: сборка подписана приватным ключом
владельца, а открытый вшит в приложение — чужой архив оно не установит.
"""
import plistlib
import re
import tarfile

VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")
# macOS отдаёт апдейтеру архив .app.tar.gz, Windows — сам установщик .exe.
PLATFORM_FILES = {
    "darwin": ("app.tar.gz", "application/gzip"),
    "windows": ("setup.exe", "application/vnd.microsoft.portable-executable"),
}


def version_key(version: str) -> tuple:
    """Версия числами: «0.10.0» новее «0.9.0», а как строка — старше."""
    numbers = []
    for part in re.split(r"[.\-+]", version.strip()):
        if not part.isdigit():
            break
        numbers.append(int(part))
    return tuple(numbers) or (0,)


def version_from_archive(stream) -> str | None:
    """Версия из Info.plist архива .app.tar.gz: ошибка в поле, набранном
    руками, ломает обновление незаметно."""
    try:
        with tarfile.open(fileobj=stream, mode="r:gz") as tar:
            for member in tar:
                if not re.fullmatch(r"(\./)?[^/]+\.app/Contents/Info\.plist", member.name):
                    continue
                handle = tar.extractfile(member)
                if handle is None or member.size > 1_000_000:
                    return None
                plist = plistlib.loads(handle.read())
                return plist.get("CFBundleShortVersionString") or plist.get("CFBundleVersion")
    except Exception:  # noqa: BLE001 — битый архив: версии нет
        return None
    return None


def version_from_name(name: str) -> str | None:
    """Audio Recorder_0.4.0_x64-setup.exe → 0.4.0"""
    found = re.search(r"_(\d+\.\d+\.\d+)_", name or "")
    return found.group(1) if found else None
