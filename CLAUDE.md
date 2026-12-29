# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Banana Splitz splits a song into six stems on the owner's own PC. It has a single user, runs on localhost only and uses only free software: no auth, no database, no cloud or paid services. Models must fit in 6 GB of VRAM. See `README.md` for setup, the HTTP routes and model switching.

## Commands

- `pnpm dev`: API on 127.0.0.1:8787 and web on 127.0.0.1:5173. The API exits at startup if ffmpeg, ffprobe, CUDA or the model files are missing.
- `pnpm test` and `pnpm typecheck`: all packages. API tests need ffmpeg and ffprobe on PATH, but no GPU.
- One package: `pnpm --filter @banana/api test` (or `@banana/web`).
- One test file: `pnpm --filter @banana/api exec vitest run test/queue.test.ts`; add `-t "name"` for one test.
- `pnpm beats`: fills in missing `beats.json` files of finished songs, without splitting them again (needs the GPU).
- Worker alone, from `worker/`: `uv run separate.py --check`, or `uv run separate.py --input song.wav --output-dir out/` (needs the GPU).

There is no linter and no Python test suite. `BANANA_API_PORT` and `BANANA_DATA_DIR` override the port and the data folder.

- When reporting infomation to me, be extremely concise and sacrifice grammar for the sake of concision. 

## Architecture

Three parts: `apps/web` (React) → `apps/api` (Hono on Node) → `worker/` (Python, one process per job).

**`packages/shared` is the contract.** Its zod schemas define the job shape, the upload limits and the worker's events. Web and API import its TypeScript source directly, so there is no build step. Python can't import it, so these need matching edits on both sides:
- Stem names: `STEMS` in `packages/shared/src/index.ts` and in `worker/separator_backend.py` (plus the model-label map there).
- Worker events: `WorkerEventSchema` and the `emit(...)` calls in `worker/separate.py`. The API writes any line that fails the schema to `worker.log` and carries on, so a mismatch is silent.
- Stage names are plain strings: `ProgressWriter` in `apps/api/src/jobs.ts` decides which stages have a percentage, and `statusText` in `apps/web/src/lib/format.ts` gives each its label (unknown ones show "Starting").

**Job lifecycle** (`apps/api/src/jobs.ts`): the upload is streamed to disk, probed and converted to `input.wav` before `POST /jobs` answers; a rejected upload leaves no folder behind. The job then waits in an in-memory queue that runs one at a time, since there is one GPU. The worker writes the stems, then the API makes the MP3 previews. The queue doesn't survive a restart: `failInterruptedJobs` marks leftover jobs as failed.

**Storage**: `FileJobStore` keeps jobs in memory and writes through to `data/jobs/{id}/job.json`. It reads the disk only at startup, so hand edits need an API restart. Files that no longer match `JobSchema` are skipped with a warning, so a new required field hides existing jobs unless it has a default. `delete` runs in the same per-job chain as the writes and removes `job.json` last, so a half-finished delete stays listed and can be retried.

**Test seam**: `JobService` takes a `Separator`. `makeContext` in `apps/api/test/helpers.ts` wires the real app and store to a `FakeSeparator` and a temp data folder.

**Player** (`apps/web/src/lib/mixer.ts`): the Library plays the open song's stems from decoded MP3 previews on one `AudioContext` clock, never from `<audio>` elements, which drift apart. Only one song is open at a time because its decoded audio takes hundreds of MB; `dispose` frees it. The mute and solo rules are in `audible.ts`.

**Speed and metronome**: `setBpm` sets one `playbackRate` on all stems (`customBpm` / exact detected BPM, 50 to 150%), and one pitch corrector on the stereo mix (`pitchCorrector.ts`, Signalsmith Stretch in an AudioWorklet) restores the pitch. At 100% the mix skips the corrector but is delayed as much (100 ms), so switching is seamless. Positions stay in song seconds and, like the clicks, go by what is heard: `Run.legs` maps the audio clock to the song, with one leg per speed. Clicks always follow the detected beats, which `fetchBeats` evens out where the detector lost the pulse (`evenBeats`) (a corrected time signature moves the accents, and 6/8 and 12/8 can add clicks between beats: `clickGrid`), bypass the corrector, and are scheduled at most 100 ms ahead, so a new speed never reaches a scheduled click. The worklet's ticks trigger the next look, because background tabs slow down timers. While playing, don't end sources or connect nodes repeatedly: Chrome then skips worklet blocks, which is heard as gaps. `pitchParam.js` patches signalsmith-stretch's processor, which is why that package is pinned. If the corrector fails to load, the song plays at its own speed, without the delay, and the BPM can't be changed.

**Worker**: stdout carries only JSON events; `separate.py` redirects stray prints to stderr, which goes to the job's `worker.log`. On CUDA out-of-memory it retries once with the smaller settings from `config.toml`. After separation, `guitar_pass.py` runs a small guitar-only model on guitar + keys + other and replaces only `guitar.wav`; if it fails, the job keeps the first guitar and `worker.log` says why. Then `beat_pass.py` finds the beats in the full mix and writes `beats.json` (`BeatsSchema`); without a clear beat, or on an error, there is no file and the job still succeeds. `progress_hook.py` patches audio-separator's internal `tqdm`, which is why that package is pinned; recheck the progress bar when upgrading it.

## Conventions

- Build every job file path through `JobPaths` (`apps/api/src/paths.ts`), which validates ids, stems and extensions. The uploaded filename is display text only.
- Start child processes with an argument array, without a shell.
- Error messages reach the page as written: throw `UploadError`, `MediaError` or `SeparationFailed` (`SeparationError` in Python) with a plain sentence that says what to do.
- Keep separation at fp32 (`use_autocast=False`): half precision gives NaN or silence on GTX 16-series cards.
- Relative imports in the API include the `.ts` extension.
- The web look comes from `design/ui-sample.html`: near-black background, cream text, one amber accent, a red (`--color-red`) used only for mute and a hovered Delete button, Bodoni Moda and Jost, 1px hairlines. Use the theme tokens and the `label` utility in `apps/web/src/index.css`.
- When the user makes or changes a decision about the project (scope, design, architecture, model, tooling), add it to the top of the entries in `LOGS.md` in the same turn, following the rules at the top of that file. Get the Philippine time with `TZ=UTC-8 date '+%Y-%m-%d %H:%M'` in Git Bash, where `TZ=Asia/Manila` silently gives UTC. The repo is public, so leave out personal details. Keep the description precise, and short.
- After a PR is merged, tag the version if it is good: update `main`, run `pnpm test` and `pnpm typecheck`, and only if both pass, put an annotated tag on the merge commit and push it (`git tag -a v0.2.0 -m "PR title (#9)"`, then `git push origin v0.2.0`). Raise the middle number for a feature and the last one for fixes, docs and tooling. Never move or reuse a pushed tag.
