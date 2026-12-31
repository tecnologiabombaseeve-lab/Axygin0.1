#!/usr/bin/env bash
set -eo pipefail

APK_PATH="${1:?apk_path obrigatório}"
ALIAS="${2:-axygin-release}"
USER_ID="${3:-anon}"
PASS="${AXYGIN_KEYSTORE_PASS:-axygin-change-me}"
OUT_DIR="${AXYGIN_ARTIFACT_DIR:-/workspace/artifacts}"
mkdir -p "$OUT_DIR"

BASE="$(basename "$APK_PATH" .apk)"
SAFE_USER="$(echo "$USER_ID" | tr -cd 'a-zA-Z0-9._-')"
KEYSTORE="${OUT_DIR}/${BASE}-${SAFE_USER}.jks"
SIGNED_APK="${OUT_DIR}/${BASE}-${SAFE_USER}-signed.apk"

echo "==> Gerando keystore exclusiva: $KEYSTORE"
rm -f "$KEYSTORE" "$SIGNED_APK"
keytool -genkeypair -v \
  -keystore "$KEYSTORE" \
  -alias "$ALIAS" \
  -keyalg RSA -keysize 2048 -validity "${AXYGIN_KEY_VALIDITY_DAYS:-10000}" \
  -storepass "$PASS" -keypass "$PASS" \
  -dname "CN=Axygin ${SAFE_USER}, OU=Forge, O=Axygin, L=Sandbox, S=Cloud, C=BR"

APKSIGNER="${ANDROID_HOME}/build-tools/${AXYGIN_ANDROID_BUILD_TOOLS:-35.0.0}/apksigner"
if [ -x "$APKSIGNER" ]; then
  echo "==> Assinando com apksigner"
  "$APKSIGNER" sign \
    --ks "$KEYSTORE" --ks-pass "pass:${PASS}" --key-pass "pass:${PASS}" \
    --ks-key-alias "$ALIAS" \
    --out "$SIGNED_APK" "$APK_PATH"
  "$APKSIGNER" verify --print-certs "$SIGNED_APK" > "${OUT_DIR}/${BASE}-verify.txt"
else
  echo "==> apksigner ausente; usando jarsigner"
  cp "$APK_PATH" "$SIGNED_APK"
  jarsigner -keystore "$KEYSTORE" -storepass "$PASS" -keypass "$PASS" \
    -sigalg SHA256withRSA -digestalg SHA-256 "$SIGNED_APK" "$ALIAS"
fi

echo "SIGNED_APK=$SIGNED_APK"
echo "KEYSTORE=$KEYSTORE"
echo "VERIFY_LOG=${OUT_DIR}/${BASE}-verify.txt"
