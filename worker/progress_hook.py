"""The only place that reaches into audio-separator's internals for progress.

Both the Demucs and the RoFormer (MDXC) code paths wrap their chunk loops in
tqdm. We swap the `tqdm` name in those modules for a shim that reports chunk
progress. If the internals change, install() returns False and callers fall
back to stage-only progress.
"""

from __future__ import annotations

import importlib
import logging
import types
from typing import Callable

log = logging.getLogger("banana.progress_hook")

ProgressFn = Callable[[float], None]

_DEMUCS_APPLY = "audio_separator.separator.uvr_lib_v5.demucs.apply"   # uses `import tqdm`
_MDXC = "audio_separator.separator.architectures.mdxc_separator"       # uses `from tqdm import tqdm`


def install(on_progress: ProgressFn) -> bool:
    shim = _make_shim(on_progress)
    patched = 0
    try:
        mod = importlib.import_module(_DEMUCS_APPLY)
        if not hasattr(getattr(mod, "tqdm", None), "tqdm"):
            raise AttributeError("demucs apply module has no tqdm.tqdm")
        mod.tqdm = types.SimpleNamespace(tqdm=shim)
        patched += 1
    except Exception as exc:  # noqa: BLE001
        log.warning("Demucs progress hook unavailable: %s", exc)
    try:
        mod = importlib.import_module(_MDXC)
        if not callable(getattr(mod, "tqdm", None)):
            raise AttributeError("mdxc_separator has no tqdm")
        mod.tqdm = shim
        patched += 1
    except Exception as exc:  # noqa: BLE001
        log.warning("RoFormer progress hook unavailable: %s", exc)
    if patched == 0:
        log.warning("No progress hook installed, using stage-only progress")
    return patched > 0


def _make_shim(on_progress: ProgressFn):
    class _ChunkProgress:
        def __init__(self, iterable, *args, **kwargs):
            self._items = list(iterable)

        def __len__(self) -> int:
            return len(self._items)

        def __iter__(self):
            total = len(self._items) or 1
            for i, item in enumerate(self._items):
                yield item
                _safe(on_progress, (i + 1) / total)

    return _ChunkProgress


def _safe(fn: ProgressFn, value: float) -> None:
    try:
        fn(value)
    except Exception as exc:  # noqa: BLE001 - progress must never break separation
        log.warning("progress callback failed: %s", exc)
