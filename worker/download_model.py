"""Download the configured model and the htdemucs_6s fallback into worker/models."""

import subprocess
import sys
import tomllib
from pathlib import Path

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
