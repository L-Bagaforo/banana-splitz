"""Download the configured model, the htdemucs_6s fallback and the guitar model into worker/models."""

import hashlib
import subprocess
import sys
import tomllib
import urllib.request
from pathlib import Path

import guitar_pass

WORKER_DIR = Path(__file__).resolve().parent
FALLBACK = "htdemucs_6s.yaml"

with (WORKER_DIR / "config.toml").open("rb") as f:
    cfg = tomllib.load(f)
model_dir = WORKER_DIR / cfg.get("model_dir", "models")
model_dir.mkdir(parents=True, exist_ok=True)

for model in dict.fromkeys([cfg["model"], FALLBACK]):
    print(f"Downloading {model} ...", file=sys.stderr)
    code = subprocess.call([
        sys.executable, "-c", "from audio_separator.utils.cli import main; main()",
        "-m", model, "--model_file_dir", str(model_dir), "--download_model_only",
    ])
    if code != 0:
        sys.exit(code)

guitar = model_dir / guitar_pass.MODEL
if not guitar.is_file():
    print(f"Downloading {guitar_pass.MODEL} ...", file=sys.stderr)
    with urllib.request.urlopen(guitar_pass.URL, timeout=60) as response:
        data = response.read()
    if hashlib.sha256(data).hexdigest() != guitar_pass.SHA256:
        sys.exit(f"{guitar_pass.MODEL} doesn't match its checksum, so it was not saved. Run `pnpm setup:worker` again.")
    guitar.write_bytes(data)
