#!/usr/bin/env bash
# Собственный сертификат подписи приложения — создаётся один раз.
#
# Не сертификат Apple: предупреждение при первой установке остаётся. Нужен
# затем, чтобы подпись у всех сборок была одна и macOS не спрашивала доступ к
# микрофону после каждого обновления.
#
# signing.p12 — закрытый ключ: в репозиторий не попадает, копия — в менеджере
# паролей. Потеря не смертельна: с новым сертификатом доступ к микрофону
# придётся один раз выдать заново на каждом компьютере.
set -euo pipefail

cd "$(dirname "$0")/../src-tauri"

OPENSSL=/usr/bin/openssl
KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"
# Пароль формальный: без него «Связка ключей» файл не принимает.
PASS="recorder"

if [ ! -f signing.p12 ]; then
  TMP=$(mktemp -d)
  trap 'rm -rf "$TMP"' EXIT
  cat > "$TMP/cert.cnf" <<'CNF'
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = Audio Recorder Signing
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
CNF
  "$OPENSSL" req -x509 -newkey rsa:2048 -sha256 -nodes -days 7300 \
    -config "$TMP/cert.cnf" -keyout "$TMP/key.pem" -out "$TMP/cert.pem" 2>/dev/null
  (umask 077 && "$OPENSSL" pkcs12 -export -name "Audio Recorder Signing" \
    -inkey "$TMP/key.pem" -in "$TMP/cert.pem" -out signing.p12 -passout "pass:$PASS")
  cp "$TMP/cert.pem" signing.crt
  echo "▶ Сертификат создан."
elif [ ! -f signing.crt ]; then
  "$OPENSSL" pkcs12 -in signing.p12 -passin "pass:$PASS" -nokeys -clcerts | "$OPENSSL" x509 -out signing.crt
fi

SIGN_ID=$("$OPENSSL" x509 -in signing.crt -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')

# Сначала в переменную: grep -q в конвейере с pipefail мог бы соврать.
IDENTITIES=$(security find-identity "$KEYCHAIN" || true)
case "$IDENTITIES" in
  *"$SIGN_ID"*) ;;
  *) security import signing.p12 -k "$KEYCHAIN" -P "$PASS" -T /usr/bin/codesign ;;
esac

# Пробная подпись: лучше узнать о проблеме сейчас, чем после сборки.
PROBE=$(mktemp)
cp /usr/bin/true "$PROBE"
echo "▶ Пробная подпись. Если macOS спросит пароль — введите пароль от Mac и нажмите «Всегда разрешать»."
if ! codesign --force --sign "$SIGN_ID" "$PROBE"; then
  echo "▶ Сертификату нужно доверие для подписи кода — macOS спросит пароль."
  security add-trusted-cert -r trustRoot -p codeSign -k "$KEYCHAIN" signing.crt
  codesign --force --sign "$SIGN_ID" "$PROBE"
fi
rm -f "$PROBE"

echo
echo "✅ Готово. Сохраните копию $PWD/signing.p12 в менеджере паролей."
