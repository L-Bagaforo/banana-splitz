"""Separator interface and the audio-separator implementation (RoFormer or Demucs)."""

from __future__ import annotations

import gc
import logging
import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Literal, Protocol

STEMS = ("vocals", "drums", "bass", "guitar", "keys", "other")

# Model stem label -> our stem name. Demucs uses "Piano"; RoFormer-SW uses lowercase "piano".
_BASE_NAMES = {"Vocals": "vocals", "Drums": "drums", "Bass": "bass", "Guitar": "guitar", "Piano": "keys", "Other": "other"}
OUTPUT_NAMES = {**_BASE_NAMES, **{k.lower(): v for k, v in _BASE_NAMES.items()}}

ProgressFn = Callable[[float], None]
Arch = Literal["roformer", "demucs"]


class SeparationError(Exception):
    """A failure with a message meant for the user."""


class CudaOutOfMemory(SeparationError):
    pass


@dataclass(frozen=True)
class SeparatorConfig:
    model: str
    model_dir: Path
    arch: Arch
    params: dict[str, Any]       # normal attempt
    retry_params: dict[str, Any]  # single retry after CUDA OOM
    guitar_overlap: int | None    # None = no second pass for the guitar
    beats: bool                   # find the beats for the metronome

    def describe(self, retry: bool) -> dict[str, Any]:
        return {"model": self.model, **(self.retry_params if retry else self.params), "guitar_pass": self.guitar_overlap is not None}


def load_config(path: Path, worker_dir: Path) -> SeparatorConfig:
    with path.open("rb") as f:
        raw = tomllib.load(f)
    model = raw["model"]
    model_dir = Path(raw.get("model_dir", "models"))
    if not model_dir.is_absolute():
        model_dir = worker_dir / model_dir

    g = raw.get("guitar", {})
    guitar_overlap = int(g.get("overlap", 2)) if g.get("enabled", False) else None
    if guitar_overlap is not None and guitar_overlap < 2:
        raise SeparationError("The [guitar] overlap in config.toml must be 2 or more.")
    beats = bool(raw.get("beats", {}).get("enabled", False))

    if model.endswith(".yaml") and "demucs" in model:
        d = raw["demucs"]
        base = {"shifts": int(d["shifts"]), "overlap": float(d["overlap"]), "segments_enabled": True}
        return SeparatorConfig(model, model_dir, "demucs",
                               {**base, "segment_size": int(d["segment"])},
                               {**base, "segment_size": int(d["oom_retry_segment"])},
                               guitar_overlap, beats)
    if model.endswith(".ckpt"):
        r = raw["roformer"]
        base = {"batch_size": 1, "overlap": int(r["overlap"]), "pitch_shift": 0}
        return SeparatorConfig(model, model_dir, "roformer",
                               {**base, "segment_size": int(r["chunk_size"]), "override_model_segment_size": False},
                               {**base, "segment_size": int(r["oom_retry_chunk_size"]), "override_model_segment_size": True},
                               guitar_overlap, beats)
    raise SeparationError(f"Unsupported model in config.toml: {model!r}. Use a .ckpt RoFormer or htdemucs .yaml.")


class Separator(Protocol):
    def separate(self, input_wav: Path, out_dir: Path, retry: bool) -> dict[str, Path]:
        """Write one WAV per stem into out_dir and return {stem: path}."""
        ...


def require_cuda() -> str:
    import torch

    if not torch.cuda.is_available():
        raise SeparationError(
            "CUDA is not available to PyTorch. Check the NVIDIA driver and that the worker "
            "env has a CUDA build of torch (run `pnpm setup:worker`). CPU fallback is disabled."
        )
    return torch.cuda.get_device_name(0)


def _is_oom(exc: BaseException) -> bool:
    import torch

    return isinstance(exc, torch.cuda.OutOfMemoryError) or "out of memory" in str(exc).lower()


class AudioSeparatorBackend:
    def __init__(self, config: SeparatorConfig) -> None:
        self.config = config

    def separate(self, input_wav: Path, out_dir: Path, retry: bool) -> dict[str, Path]:
        import torch
        from audio_separator.separator import Separator as AudioSeparator

        cfg = self.config
        if not (cfg.model_dir / cfg.model).is_file():
            raise SeparationError(f"Model {cfg.model} is not downloaded. Run `pnpm setup:worker`.")
        params = cfg.retry_params if retry else cfg.params
        arch_kw = {"demucs_params": params} if cfg.arch == "demucs" else {"mdxc_params": params}

        out_dir.mkdir(parents=True, exist_ok=True)
        sep = AudioSeparator(
            log_level=logging.WARNING,
            model_file_dir=str(cfg.model_dir),
            output_dir=str(out_dir),
            output_format="WAV",
            use_autocast=False,  # fp32 only: fp16/autocast gives NaN/silence on GTX 16xx
            **arch_kw,
        )
        try:
            if sep.torch_device is None or sep.torch_device.type != "cuda":
                raise SeparationError(f"audio-separator picked device {sep.torch_device}, not CUDA.")
            sep.load_model(model_filename=cfg.model)
            files = sep.separate(str(input_wav), OUTPUT_NAMES)
        except SeparationError:
            raise
        except Exception as exc:
            if _is_oom(exc):
                raise CudaOutOfMemory(str(exc)) from exc
            raise
        finally:
            del sep
            gc.collect()
            torch.cuda.empty_cache()

        result: dict[str, Path] = {}
        for f in files:
            p = Path(f)
            if not p.is_absolute():
                p = out_dir / p
            if p.stem in STEMS:
                result[p.stem] = p
        missing = [s for s in STEMS if s not in result]
        if missing:
            raise SeparationError(f"Model did not produce stems: {', '.join(missing)}")
        return result
