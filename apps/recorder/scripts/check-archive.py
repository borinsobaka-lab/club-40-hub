"""Архив обновления: внутри только Audio Recorder.app, без служебных «._» файлов.

На «._Audio Recorder.app» установщик обновлений останавливается, и версия в
клубах не меняется (так вышло с 0.4.2).
"""
import sys
import tarfile

APP = "Audio Recorder.app"

with tarfile.open(sys.argv[1], "r:gz") as tar:
    names = tar.getnames()

extra = [n for n in names if n.split("/")[0] != APP or any(p.startswith("._") for p in n.split("/"))]
if extra or f"{APP}/Contents/Info.plist" not in names:
    print("❌ Архив обновления собран неверно, выкладывать нельзя.", file=sys.stderr)
    print("\n".join(extra[:20]) or "Нет Info.plist", file=sys.stderr)
    sys.exit(1)
print(f"Архив обновления проверен: {len(names)} записей, лишних нет.")
