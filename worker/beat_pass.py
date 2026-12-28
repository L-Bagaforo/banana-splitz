"""Beat times for the metronome, found in the full mix by Beat This! (CPJKU, MIT license).

Runs last in separate.py. On its own, for a song that is already split:
uv run beat_pass.py --input input.wav --output beats.json
"""

from __future__ import annotations

import argparse
import gc
import json
import logging
import os
import sys
from pathlib import Path

MODEL = "beat_this_final0.ckpt"
# The authors' own copy, checked after the download (download_model.py).
URL = "https://cloud.cp.jku.at/public.php/dav/files/7ik4RrBKTS273gp/final0.ckpt"
SHA256 = "8c328b45f59d8dd3dff219253ff6a8d6482be57d0133a29140e2febbf8eb8331"

FPS = 50  # the model gives one value per 20 ms
SPAN = 8  # beats per tempo measurement, which evens out small errors in single gaps


class NoBeat(Exception):
    """The song has no clear beat."""


def _between_frames(logits, seconds: float) -> float:
    """Moves a peak to the top of the parabola through its frame and both neighbours, for steps finer than 20 ms."""
    i = round(seconds * FPS)
    if not 0 < i < len(logits) - 1:
        return seconds
    before, peak, after = (float(v) for v in logits[i - 1 : i + 2])
    bend = before - 2 * peak + after
    shift = 0.5 * (before - after) / bend if bend < 0 else 0.0
    return (i + max(-0.5, min(0.5, shift))) / FPS


def find_beats(input_wav: Path, model_path: Path) -> dict:
    """{bpm, beats, downbeats}, times in seconds. Every downbeat is also in beats. Raises NoBeat."""
    import numpy as np
    import soundfile as sf
    import torch
    from beat_this.inference import Audio2Frames
    from beat_this.model.postprocessor import Postprocessor

    # Given a missing file, beat_this would download one without checking it.
    if not model_path.is_file():
        raise FileNotFoundError(f"Model {model_path.name} is not downloaded. Run `pnpm setup:worker`.")
    audio, rate = sf.read(str(input_wav), dtype="float32", always_2d=True)

    model = Audio2Frames(str(model_path), device="cuda", float16=False)  # fp32, like the other models
    try:
        beat_logits, downbeat_logits = (x.cpu() for x in model(audio, rate))
    finally:
        del model
        gc.collect()
        torch.cuda.empty_cache()
    if not (torch.isfinite(beat_logits).all() and torch.isfinite(downbeat_logits).all()):
        raise ValueError("the result contains NaN/inf values")

    frames, down_frames = Postprocessor(type="minimal", fps=FPS)(beat_logits, downbeat_logits)
    if len(frames) <= SPAN:
        raise NoBeat(f"no clear beat (found {len(frames)})")
    beats = np.array([_between_frames(beat_logits, t) for t in frames])
    gap = float(np.median(beats[SPAN:] - beats[:-SPAN])) / SPAN
    return {
        "bpm": round(60 / gap, 2),
        "beats": [round(float(t), 4) for t in beats],
        "downbeats": [round(float(t), 4) for t in beats[np.isin(frames, down_frames)]],
    }


def write_beats(input_wav: Path, model_path: Path, output: Path) -> dict:
    """Writes the file in one step, so a reader never sees half of it."""
    result = find_beats(input_wav, model_path)
    temp = output.with_suffix(".tmp")
    try:
        temp.write_text(json.dumps(result), encoding="utf-8")
        os.replace(temp, output)
    finally:
        temp.unlink(missing_ok=True)
    return result


def main() -> int:
    from separator_backend import load_config, require_cuda

    worker_dir = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    try:
        require_cuda()
        config = load_config(worker_dir / "config.toml", worker_dir)
        result = write_beats(args.input, config.model_dir / MODEL, args.output)
    except NoBeat as exc:
        logging.warning("beat pass: %s", exc)
        print(exc)
        return 1
    except Exception as exc:  # noqa: BLE001
        logging.exception("beat pass failed")
        print(exc)
        return 1
    import torch

    peak = round(torch.cuda.max_memory_reserved() / 2**20)
    print(f"{result['bpm']:.0f} BPM, {len(result['beats'])} beats (peak VRAM {peak} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
