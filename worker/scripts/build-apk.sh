#!/usr/bin/env bash
set -eo pipefail
# Não usar 'set -u' antes de capturar PID opcional ($!) nem pipes que fecham cedo.

PROJECT_DIR="${1:-.}"
VARIANT="${2:-release}"
USE_RUST="${3:-true}"
CLEAN="${4:-false}"
ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
NDK_VER="${AXYGIN_ANDROID_NDK:-27.0.12077973}"
ANDROID_NDK_HOME="${ANDROID_HOME}/ndk/${NDK_VER}"
MIN_SDK="${AXYGIN_ANDROID_MIN_SDK:-26}"

cd "$PROJECT_DIR"
echo "==> Projeto: $(pwd)"
echo "==> Variant: $VARIANT | Rust: $USE_RUST | NDK: $ANDROID_NDK_HOME | minSdk: $MIN_SDK"

# 1) Checksums (se existir)
if [ -f "checksums.txt" ]; then
  echo "==> Verificando checksums..."
  sha256sum -c checksums.txt
fi

# 2) Extração segura (sequencial; evita unzip -Z1 | head -1 -> SIGPIPE 141)
extract_safe() {
  local zip="$1" dest="$2"
  mkdir -p "$dest"
  unzip -o -q "$zip" -d "$dest"
}

# 3) Toolchain NDK + Rust
if [ "$USE_RUST" = "true" ] && [ -f "rust/Cargo.toml" ]; then
  echo "==> Preparando Rust + NDK"
  export ANDROID_NDK_HOME
  export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="${ANDROID_NDK_HOME}/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android${MIN_SDK}-clang"
  export CARGO_TARGET_ARMV7_LINUX_ANDROIDEABI_LINKER="${ANDROID_NDK_HOME}/toolchains/llvm/prebuilt/linux-x86_64/bin/armv7a-linux-androideabi${MIN_SDK}-clang"
  export CARGO_TARGET_X86_64_LINUX_ANDROID_LINKER="${ANDROID_NDK_HOME}/toolchains/llvm/prebuilt/linux-x86_64/bin/x86_64-linux-android${MIN_SDK}-clang"

  # Se Cargo.lock tiver crate cc, configura CC_* para clang do NDK; senão link direto.
  if grep -q '^name = "cc"$' rust/Cargo.lock 2>/dev/null; then
    echo "==> Crate cc detectado; configurando CC_* para NDK"
    export CC_aarch64_linux_android="${ANDROID_NDK_HOME}/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android${MIN_SDK}-clang"
    export CC_armv7_linux_androideabi="${ANDROID_NDK_HOME}/toolchains/llvm/prebuilt/linux-x86_64/bin/armv7a-linux-androideabi${MIN_SDK}-clang"
  else
    echo "==> Nenhuma dependência compila C; usando linker direto do NDK"
  fi

  # Bibliotecas padrão API 26+ esperadas: libandroid, liblog, libaaudio
  mkdir -p app/src/main/jniLibs/arm64-v8a app/src/main/jniLibs/armeabi-v7a
  (
    cd rust
    cargo ndk -t arm64-v8a -t armeabi-v7a -o ../app/src/main/jniLibs build --release
  )
  echo "==> .so gerados:"
  find app/src/main/jniLibs -name '*.so' -exec file {} \;
fi

# 4) Gradle (Kotlin/Java + C++ CMake + Python Chaquopy)
if [ -x "./gradlew" ]; then GRADLE_CMD="./gradlew"; else GRADLE_CMD="gradle"; fi
if [ "$CLEAN" = "true" ]; then $GRADLE_CMD clean --no-daemon; fi

if [ "$VARIANT" = "release" ]; then
  $GRADLE_CMD assembleRelease --no-daemon --stacktrace
else
  $GRADLE_CMD assembleDebug --no-daemon --stacktrace
fi

# 5) Localiza APK
APK_REL=$(find app/build/outputs/apk -name "*.apk" | sort | sed -n '1p')
if [ -z "$APK_REL" ]; then
  echo "ERRO: APK não encontrado após build" >&2
  exit 1
fi
echo "APK_PATH=$(realpath "$APK_REL")"
