"""Split one WAV into six stems.

stdout: JSON lines only (one event per line). Everything else goes to stderr.
Exit code 0 on success, 1 on failure (after an `error` event).

Usage: uv run separate.py --input song.wav --output-dir out/
       uv run separate.py --check     (environment check, one `check` event)
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import sys
import time
from pathlib import Path

# Keep the real stdout for events; send any stray prints (libraries) to stderr.
_EVENTS = sys.stdout
sys.stdout = sys.stderr

WORKER_DIR = Path(__file__).resolve().parent


def emit(event: dict) -> None:
    _EVENTS.write(json.dumps(event) + "\n")
    _EVENTS.flush()


def stem_stats(path: Path) -> dict:
    import numpy as np
    import soundfile as sf

    data, _ = sf.read(str(path), dtype="float32")
    if not np.isfinite(data).all():
        return {"finite": False, "rms_db": None, "peak": None}
    rms = float(np.sqrt(np.mean(np.square(data)))) if data.size else 0.0
    return {
        "finite": True,
        "rms_db": round(20 * math.log10(rms), 1) if rms > 0 else None,
        "peak": round(float(np.max(np.abs(data))), 4) if data.size else 0.0,
    }


def check(config_path: Path) -> int:
    problems: list[str] = []
    device = None
    model = None
    try:
        import beat_pass
        import guitar_pass
        from separator_backend import SeparationError, load_config, require_cuda

        try:
            config = load_config(config_path, WORKER_DIR)
            model = config.model
            if not (config.model_dir / config.model).is_file():
                problems.append(f"Model {config.model} is not downloaded (run `pnpm setup:worker`).")
            if config.guitar_overlap is not None and not (config.model_dir / guitar_pass.MODEL).is_file():
                problems.append(f"Model {guitar_pass.MODEL} is not downloaded (run `pnpm setup:worker`).")
            if config.beats:
                if not (config.model_dir / beat_pass.MODEL).is_file():
                    problems.append(f"Model {beat_pass.MODEL} is not downloaded (run `pnpm setup:worker`).")
                import beat_this  # noqa: F401
        except (OSError, KeyError, ValueError, SeparationError) as exc:
            problems.append(f"worker/config.toml is invalid: {exc}")
        try:
            device = require_cuda()
        except SeparationError as exc:
            problems.append(str(exc))
        import audio_separator  # noqa: F401
    except ImportError as exc:
        problems.append(f"Worker Python packages are missing ({exc}); run `pnpm setup:worker`.")
    emit({"type": "check", "ok": not problems, "problems": problems, "device": device, "model": model})
    return 0 if not problems else 1


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path)
    parser.add_argument("--output-dir", type=Path)
    parser.add_argument("--beats-file", type=Path, help="write the beat times here, if [beats] is enabled")
    parser.add_argument("--config", type=Path, default=WORKER_DIR / "config.toml")
    parser.add_argument("--check", action="store_true", help="check CUDA, config and model files, then exit")
    args = parser.parse_args()

    logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

    if args.check:
        return check(args.config)
    if args.input is None or args.output_dir is None:
        parser.error("--input and --output-dir are required")

    try:
        from separator_backend import (
            AudioSeparatorBackend, CudaOutOfMemory, SeparationError, load_config, require_cuda,
        )

        emit({"type": "stage", "stage": "starting"})
        config = load_config(args.config, WORKER_DIR)
        if not args.input.is_file():
            raise SeparationError(f"Input file not found: {args.input}")
        device = require_cuda()

        import torch
        import beat_pass
        import guitar_pass
        import progress_hook

        def on_progress(value: float) -> None:
            emit({"type": "progress", "value": round(value, 4)})

        progress_hook.install(on_progress)
        backend = AudioSeparatorBackend(config)

        started = time.perf_counter()
        torch.cuda.reset_peak_memory_stats()
        retry = False
        emit({"type": "stage", "stage": "separating", "settings": config.describe(retry)})
        try:
            stems = backend.separate(args.input, args.output_dir, retry)
        except CudaOutOfMemory:
            retry = True
            logging.warning("CUDA out of memory, retrying with %s", config.describe(retry))
            torch.cuda.reset_peak_memory_stats()
            emit({"type": "stage", "stage": "retrying", "settings": config.describe(retry)})
            try:
                stems = backend.separate(args.input, args.output_dir, retry)
            except CudaOutOfMemory as exc:
                raise SeparationError(
                    "GPU ran out of memory even with the smaller retry setting. Close other GPU apps and try again."
                ) from exc

        settings = config.describe(retry)
        if config.guitar_overlap is not None:
            emit({"type": "stage", "stage": "guitar"})
            try:
                guitar_pass.refine(stems, config.model_dir / guitar_pass.MODEL, config.guitar_overlap, on_progress)
            except Exception:  # noqa: BLE001 - the main model's guitar is still good, so don't lose the whole job
                logging.exception("guitar pass failed, keeping the main model's guitar")
                settings["guitar_pass"] = False

        if config.beats and args.beats_file is not None:
            emit({"type": "stage", "stage": "beats"})
            beats_started = time.perf_counter()
            try:
                found = beat_pass.write_beats(args.input, config.model_dir / beat_pass.MODEL, args.beats_file)
                logging.info("beat pass: %s BPM, %d beats in %.1f s",
                             found["bpm"], len(found["beats"]), time.perf_counter() - beats_started)
            except beat_pass.NoBeat as exc:
                logging.warning("beat pass: %s, so this song has no metronome", exc)
            except Exception:  # noqa: BLE001 - the stems are fine without a metronome
                logging.exception("beat pass failed, so this song has no metronome")

        emit({"type": "stage", "stage": "checking"})
        stats = {name: stem_stats(path) for name, path in stems.items()}
        bad = [n for n, s in stats.items() if not s["finite"]]
        if bad:
            raise SeparationError(f"Stems contain NaN/inf values: {', '.join(bad)}")

        emit({
            "type": "done",
            "stems": {k: str(v) for k, v in stems.items()},
            "stats": stats,
            "seconds": round(time.perf_counter() - started, 1),
            "settings": settings,
            "device": device,
            "peak_vram_mb": round(torch.cuda.max_memory_allocated() / 2**20),
            "peak_vram_reserved_mb": round(torch.cuda.max_memory_reserved() / 2**20),
        })
        return 0
    except Exception as exc:  # noqa: BLE001
        is_user_error = type(exc).__name__ in ("SeparationError", "CudaOutOfMemory")
        logging.exception("separation failed")
        emit({"type": "error", "message": str(exc) if is_user_error else f"Worker crashed: {exc}"})
        return 1


if __name__ == "__main__":
    sys.exit(main())
