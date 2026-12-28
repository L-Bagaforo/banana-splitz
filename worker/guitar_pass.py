"""Second pass for the guitar stem: a small guitar-only Mel-Band RoFormer.

It runs on guitar + keys + other, so vocals, drums and bass can't leak in, and
replaces only guitar.wav. That sounds less watery than the main model's guitar.
"""

from __future__ import annotations

import functools
import gc
import os
from pathlib import Path
from typing import Callable

MODEL = "becruily_guitar.ckpt"
# Pinned to one upload, and checked after the download (download_model.py).
URL = "https://huggingface.co/becruily/mel-band-roformer-guitar/resolve/dfa90f7a2bc7cedd6be86606584ae4a96ac44e9e/becruily_guitar.ckpt"
SHA256 = "83472bbf125774af5282d2e0b86df89eaf2dd45e8a4ec8d68e820ebf3e42a83c"

INPUTS = ("guitar", "keys", "other")
SAMPLE_RATE = 44100
CHUNK = 485100  # 11 s, the length the model was trained on


def _load(path: Path):
    import torch
    from audio_separator.separator.uvr_lib_v5.roformer import mel_band_roformer as mbr

    # From the model's own config file. MelBandRoformer accepts mlp_expansion_factor
    # but doesn't pass it on, so the mask estimator gets it here.
    original = mbr.MaskEstimator
    mbr.MaskEstimator = functools.partial(original, mlp_expansion_factor=1)
    try:
        model = mbr.MelBandRoformer(
            dim=256, depth=4, stereo=True, num_stems=1, time_transformer_depth=1, freq_transformer_depth=1,
            num_bands=60, dim_head=64, heads=8, attn_dropout=0.0, ff_dropout=0.0, flash_attn=True,
            dim_freqs_in=1025, sample_rate=SAMPLE_RATE, stft_n_fft=2048, stft_hop_length=441,
            stft_win_length=2048, stft_normalized=False, mask_estimator_depth=2,
        )
    finally:
        mbr.MaskEstimator = original
    # weights_only: a .ckpt is a pickle, which could otherwise run code.
    model.load_state_dict(torch.load(path, map_location="cpu", weights_only=True))
    return model.cuda().eval()  # fp32, like the main model


def _separate(model, audio, overlap: int, on_progress: Callable[[float], None]):
    """audio: float32 (samples, 2). Overlapping chunks are blended with a Hann window."""
    import torch
    from torch.nn.functional import pad

    x = torch.from_numpy(audio.T.copy())
    length = x.shape[1]
    edge = CHUNK // 2
    x = pad(x, (edge, edge + CHUNK))
    window = torch.hann_window(CHUNK, periodic=False).clamp_min(1e-3)
    out = torch.zeros_like(x)
    weight = torch.zeros(x.shape[1])
    starts = range(0, length + edge + 1, CHUNK // overlap)
    with torch.inference_mode():
        for i, start in enumerate(starts):
            y = model(x[None, :, start : start + CHUNK].cuda()).cpu().reshape(2, -1)[:, :CHUNK]
            size = y.shape[1]
            out[:, start : start + size] += y * window[:size]
            weight[start : start + size] += window[:size]
            on_progress((i + 1) / len(starts))
    return (out / weight.clamp_min(1e-6))[:, edge : edge + length].T.numpy()


def refine(stems: dict[str, Path], model_path: Path, overlap: int, on_progress: Callable[[float], None]) -> None:
    """Replace the guitar stem's file. On any failure the old file is left as it was."""
    import numpy as np
    import soundfile as sf
    import torch

    parts = []
    for name in INPUTS:
        data, rate = sf.read(str(stems[name]), dtype="float32", always_2d=True)
        if rate != SAMPLE_RATE or data.shape[1] != 2:
            raise ValueError(f"{name} is {rate} Hz with {data.shape[1]} channels, expected {SAMPLE_RATE} Hz stereo")
        parts.append(data)
    length = min(len(p) for p in parts)

    model = _load(model_path)
    try:
        guitar = _separate(model, sum(p[:length] for p in parts), overlap, on_progress)
    finally:
        del model
        gc.collect()
        torch.cuda.empty_cache()
    if not np.isfinite(guitar).all():
        raise ValueError("the result contains NaN/inf values")

    target = stems["guitar"]
    temp = target.with_suffix(".tmp")
    try:
        sf.write(str(temp), np.clip(guitar, -1, 1), SAMPLE_RATE, format="WAV", subtype="PCM_16")
        os.replace(temp, target)
    finally:
        temp.unlink(missing_ok=True)
