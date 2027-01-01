#!/usr/bin/env python3
import hashlib, os, subprocess, sys, zipfile
from pathlib import Path

ANDROID_HOME = Path(os.environ.get("ANDROID_HOME", "/opt/android-sdk"))
NDK_VER = os.environ.get("AXYGIN_ANDROID_NDK", "27.0.12077973")
NDK_DIR = ANDROID_HOME / "ndk" / NDK_VER

def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def verify_checksums(manifest: Path) -> bool:
    if not manifest.exists():
        return True
    ok = True
    for line in manifest.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        expected, name = line.split(maxsplit=1)
        p = manifest.parent / name.strip()
        if not p.exists():
            print(f"[checksum] ausente: {p}", file=sys.stderr); ok = False; continue
        actual = sha256(p)
        if actual != expected:
            print(f"[checksum] MISMATCH {p}: {actual} != {expected}", file=sys.stderr); ok = False
        else:
            print(f"[checksum] ok: {p.name}")
    return ok

def safe_extract_zip(zip_path: Path, dest: Path):
    # Extração sequencial: nunca usa `unzip -Z1 | head -1`, evitando SIGPIPE 141.
    dest.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as zf:
        zf.extractall(dest)

def check_android_libs():
    sysroot = NDK_DIR / "toolchains/llvm/prebuilt/linux-x86_64/sysroot/usr/lib"
    required = {
        "libandroid": ["aarch64-linux-android/26/libandroid.so", "arm-linux-androideabi/26/libandroid.so"],
        "liblog": ["aarch64-linux-android/26/liblog.so", "arm-linux-androideabi/26/liblog.so"],
        "libaaudio": ["aarch64-linux-android/26/libaaudio.so", "arm-linux-androideabi/26/libaaudio.so"],
    }
    missing = []
    for name, rels in required.items():
        if not any((sysroot / r).exists() for r in rels):
            missing.append(name)
    if missing:
        print(f"[ndk] AVISO: libs ausentes no sysroot: {missing}", file=sys.stderr)
    else:
        print("[ndk] libandroid, liblog, libaaudio (API 26+) confirmadas.")
    return not missing

def setup_rust_targets():
    targets = [
        "aarch64-linux-android",
        "armv7-linux-androideabi",
        "x86_64-linux-android",
        "i686-linux-android",
    ]
    for t in targets:
        subprocess.run(["rustup", "target", "add", t], check=False)
    print("[rust] targets Android prontos.")

if __name__ == "__main__":
    manifest = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("checksums.txt")
    if not verify_checksums(manifest):
        sys.exit(1)
    if not NDK_DIR.exists():
        print(f"[ndk] NDK não encontrado em {NDK_DIR}", file=sys.stderr)
        sys.exit(2)
    ok = check_android_libs()
    setup_rust_targets()
    sys.exit(0 if ok else 3)
