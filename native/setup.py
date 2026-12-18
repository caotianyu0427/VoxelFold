"""Consent-based, per-user setup and launcher for the VoxelFold CPU service."""

import hashlib
import os
from pathlib import Path
import platform
import struct
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
import venv

HERE = Path(__file__).resolve().parent
REQUIREMENTS = HERE / "requirements.txt"
MODEL_NAME = "synthseg-2.0.onnx"
MODEL_URL = "https://huggingface.co/qsmxt/qsm-onnx-weights/resolve/main/" + MODEL_NAME
MODEL_SHA256 = "c0a09b745d50527fceb36f2a6876991a8e41a11b3daa6eb1aa368c69a96d76d1"
MODEL_BYTES = 52_998_426
CHECK = "import numpy, scipy.ndimage, onnxruntime"


def data_dir():
    if sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    elif sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
    else:
        base = Path.home() / ".local" / "share"
    return base / "VoxelFold" / "native"


class ModelRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        url = urllib.parse.urlsplit(newurl)
        host = url.hostname or ""
        if (url.scheme != "https" or url.port not in (None, 443) or url.username is not None
                or not (host == "huggingface.co" or host.endswith((".hf.co", ".huggingface.co")))):
            raise RuntimeError("The model download redirected to an unexpected address.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def valid_model(path):
    if not path.is_file() or path.stat().st_size != MODEL_BYTES:
        return False
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == MODEL_SHA256


def download_model(path):
    print("Downloading and verifying SynthSeg 2.0...", flush=True)
    opener = urllib.request.build_opener(ModelRedirect())
    with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".part", delete=False) as tmp:
        partial = Path(tmp.name)
    try:
        with opener.open(MODEL_URL, timeout=60) as src, partial.open("wb") as dst:
            size = 0
            while chunk := src.read(1024 * 1024):
                size += len(chunk)
                if size > MODEL_BYTES:
                    raise RuntimeError("The downloaded model exceeds its expected size.")
                dst.write(chunk)
        if not valid_model(partial):
            raise RuntimeError("Model size or SHA-256 verification failed. No model was installed.")
        partial.replace(path)
    finally:
        partial.unlink(missing_ok=True)


def ready(python, marker):
    if not (python.is_file() and marker.is_file()):
        return False
    try:
        result = subprocess.run([python, "-I", "-B", "-c", CHECK], capture_output=True)
        return result.returncode == 0
    except OSError:
        return False


def install(runtime, python, marker):
    print("Preparing a private Python environment...", flush=True)
    marker.unlink(missing_ok=True)
    venv.EnvBuilder(with_pip=True).create(runtime)
    env = {key: val for key, val in os.environ.items() if not key.upper().startswith("PIP_")}
    env["PIP_CONFIG_FILE"] = os.devnull
    pip = [python, "-I", "-B", "-m", "pip", "--isolated", "--disable-pip-version-check",
           "--no-input", "--no-cache-dir"]
    subprocess.run([*pip, "install", "--only-binary=:all:", "--require-hashes",
                    "--index-url", "https://pypi.org/simple", "--force-reinstall",
                    "-r", REQUIREMENTS], check=True, env=env)
    subprocess.run([*pip, "check"], check=True, env=env)
    subprocess.run([python, "-I", "-B", "-c", CHECK], check=True)
    marker.touch()


def main():
    if (sys.implementation.name != "cpython" or sys.version_info[:2] not in ((3, 11), (3, 12))
            or struct.calcsize("P") != 8):
        raise RuntimeError("Please use 64-bit CPython 3.11 or 3.12. See native/SETUP.md.")
    if not (HERE / "serve.py").is_file() or not (HERE.parent / "index.html").is_file():
        raise RuntimeError("Extract the complete VoxelFold package before launching.")
    base = data_dir()
    lock_id = hashlib.sha256(REQUIREMENTS.read_bytes()).hexdigest()[:12]
    runtime = base / f"{sys.implementation.cache_tag}-{platform.machine()}-{lock_id}"
    python = runtime / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    marker = runtime / ".ready"
    model = base / MODEL_NAME
    need_runtime = not ready(python, marker)
    need_model = not valid_model(model)
    if need_runtime or need_model:
        print("VoxelFold | Optional local AI setup")
        print(f"Install or repair files for this user in {base}")
        if need_runtime:
            print("Get pinned CPU packages from PyPI and verify each wheel's SHA-256.")
        if need_model:
            print("Get the 53 MB SynthSeg 2.0 model from Hugging Face and verify its SHA-256.")
        print("No scan is needed for setup. See native/SETUP.md for sources and removal.")
        if input("Continue? [y/N] ").strip().lower() not in {"y", "yes"}:
            print("Setup cancelled. Open index.html for the standalone viewer.")
            return 0
        base.mkdir(mode=0o700, parents=True, exist_ok=True)
        if need_runtime:
            install(runtime, python, marker)
        if need_model:
            download_model(model)
    print("Starting VoxelFold locally. Keep this window open.", flush=True)
    # Keep the sibling engine.py importable while ignoring PYTHONPATH and user packages.
    return subprocess.run([python, "-E", "-s", "-B", HERE / "serve.py", "--model", model],
                          cwd=HERE).returncode


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyboardInterrupt, EOFError):
        print("\nVoxelFold stopped.")
    except RuntimeError as error:
        sys.exit(str(error))
    except (OSError, subprocess.CalledProcessError):
        sys.exit("Setup could not finish. Check network access, storage and Python support. "
                 "See native/SETUP.md, then run the launcher again.")
