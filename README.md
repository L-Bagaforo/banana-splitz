# Banana Splitz

A personal, localhost-only app that splits a song into six stems: vocals, drums, bass, guitar, keys and other.
Everything runs on your own PC. It uses the BS-Roformer-SW model through
[audio-separator](https://github.com/nomadkaraoke/python-audio-separator) and runs on an NVIDIA GPU.

## Setup

You need Windows with an NVIDIA GPU (6 GB VRAM is enough), Node 22 or newer, pnpm, [uv](https://docs.astral.sh/uv/),
and ffmpeg and ffprobe on your PATH.

1. `pnpm install`
2. `pnpm setup:worker` creates the Python 3.11 environment with CUDA PyTorch and downloads the models
   (BS-Roformer-SW, a small guitar model, a beat model and the htdemucs_6s fallback, about 900 MB).
3. `pnpm dev` starts the API (http://127.0.0.1:8787) and the web page together. Open **http://127.0.0.1:5173**.
   At startup the API checks ffmpeg, ffprobe, CUDA and the model files, and tells you exactly what is missing.
4. `pnpm test` runs the tests. They use a fake separator, so no GPU is needed.

## How it works

- The web app (`apps/web`: Vite, React, Tailwind, shadcn/ui, TanStack Query, wouter) has three pages: Home (`/`),
  Split (`/split`) and Library (`/library`). On Split you drop a song into the drop zone or pick one with
  **Drop a song**, then follow its progress. The app polls the job list every 1.5 s while something is queued or running.
  In Library, one finished song is open at a time, next to a sidebar with all songs. The button at the left hides and shows it;
  under 1024 px the sidebar slides over the song instead. The song's six stems play, pause and seek together from the MP3 previews.
  Each stem has its waveform (click or use the arrow keys to seek), mute and solo buttons,
  and a button that downloads the WAV. With any solo on, only soloed stems are heard, and mute wins over solo.
  The stems and the metronome each have a volume slider. Like mute and solo, the volumes aren't saved or used in downloads.
  The metronome button clicks on the song's own beats, higher on the first beat of each bar.
  The BPM next to it can be changed (arrow for − and +, mouse wheel, or type it). That changes the speed
  of the song too, from 50 to 150%, and keeps its pitch. Downloads stay at the original speed.
  The time signature next to it comes from the detected beats. Click it to correct it, which is saved with the song and
  moves the metronome's accents to the first count of each bar. For 6/8 and 12/8 it also adds two clicks inside each beat,
  unless the bars were heard in threes. A 6/8 song can show as 2/4 until corrected, since only the beats are heard, not their unit.
  Drag over a waveform to repeat that part, from beat to beat. Drag the shaded part to move it.
  In the play bar, − and + move each end by a beat, and ‹ and › move the whole loop by a beat. The × there, Escape on a waveform or a click outside the loop ends it. Without beats, the loop doesn't snap.
  **Delete** removes a song and its files from the PC for good, after a confirmation.
  Vite proxies `/jobs` and `/health` to the API, so the browser only talks to one address.
- `POST /jobs` takes one file (mp3, wav, flac, m4a or ogg, up to 150 MB and 10 minutes) and returns the job.
  `GET /jobs` lists all jobs and `GET /jobs/:id` returns one.
- `DELETE /jobs/:id` deletes a finished or failed song and its whole folder for good, and answers 204. It answers 404 for
  an unknown song, 409 while the song is queued or being split, and 500 if a file is in use; then try again.
- `PATCH /jobs/:id` with `{"timeSignature": "6/8"}` corrects a finished song's time signature, and `null` goes back to the
  detected one. It answers 200 with the job, 400 for an unknown value, 404 for an unknown song, 409 if the song isn't
  finished, and 500 if it couldn't be saved.
- Jobs run one at a time. The worker (`worker/separate.py`) reports progress as JSON lines on stdout.
- When a job is done, `GET /jobs/:id/stems/{stem}.mp3` serves a 192 kbps preview and `GET /jobs/:id/stems/{stem}.wav`
  downloads the WAV. `GET /jobs/:id/beats` returns the BPM and the beat times, or 404 if no beat was found.
- Everything lives in `data/jobs/{id}/` as plain files: `job.json`, the original upload, `input.wav`, `stems/`,
  `previews/`, `beats.json` and `worker.log`.
- If the API restarts while jobs are queued or running, those jobs are marked as failed. Finished jobs stay.

## Switching the model

Open `worker/config.toml`, change `model` and save. The next job uses the new model; you don't need to restart anything.

- `model = "BS-Roformer-SW.ckpt"`: best quality. A 4–5 minute song takes about 3 minutes on a GTX 1660 Super.
- `model = "htdemucs_6s.yaml"`: the older model. It's much faster (about 20 s) but more watery.

A second, smaller model ([becruily's guitar model](https://huggingface.co/becruily/mel-band-roformer-guitar)) then redoes
the guitar stem, which makes it less watery and adds about a minute per song. Set `enabled = false` under `[guitar]` to skip it.

## Metronome

After a split, [Beat This!](https://github.com/CPJKU/beat_this) finds the beats in the full mix, which adds a second or two.
If a song has no clear beat, it still finishes and its metronome is disabled; `worker.log` says why.
Where the detector loses a steady beat, such as in a drum fill or with vocals only, the page evens the beats out. `beats.json` keeps them as detected.
Set `enabled = false` under `[beats]` in `worker/config.toml` to skip it.

`pnpm beats` finds the beats of songs that were split without them. Run it while no song is being split.

## Precision

Separation always uses full precision (fp32). Half precision can give NaN or silent output on GTX 16-series cards.
