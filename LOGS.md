# Decision log

Decisions that shape Banana Splitz, newest first. Times are Philippine time (PHT, UTC+8).

- Add new decisions at the top, using the format of the entries below.
- Don't rewrite or delete an old decision when it changes. Add a new entry, and add a **Status** line to the old one that points to it.
- An entry without a **Status** line still applies.

## 2026-12-29 06:57 PHT: A long regular part is never replaced by the metronome

- Only parts that sound random get clicks filled in. Regular beats stay, also in another tempo with short fills between them.
- If the beat comes back at half or double count after a part without one, the clicks line up with it, still one per beat.
- The clicks stop in a silence of more than eight beats. Through a shorter pause of the singer they go on.
- Without a usual bar length, the bars in a filled-in part are as long as the last one before it.
- For 6/8 and 12/8, slower parts get the added clicks too. A break is judged by the tempo around it.

## 2026-12-29 05:52 PHT: The metronome goes on steadily where no beat can be heard

**Status:** Still applies, except for long silences and regular beats at another count (2026-12-29 06:57).

- In a part without a beat to hear, such as vocals only, the detected beats are close to random. After at least 16 steady beats, the clicks now go on at the pace before it, until a long steady part follows or to the end.
- The bars are counted on there, so the accents stay regular. Filling in missed beats no longer makes bars longer either.
- Parts that slow down, or have a steady tempo of their own, stay as detected.

## 2026-12-27 12:05 PHT: Detected beats are evened out when a song opens

**Status:** Still applies, except that parts with only random beats no longer stay as detected (2026-12-29 05:52).

- The detector sometimes takes hits between the beats for beats, as in a drum fill, or misses beats. Between two steady parts, the app now drops the wrong beats and fills in the missing ones.
- A place where the steady beat doesn't line up again, or without beats for more than four, stays as detected. The tempo may really change there.
- The clicks, the time signature and loops all use the evened beats. `beats.json` keeps the detected ones, so old songs need no rerun.
- For 6/8 and 12/8, no clicks are added between beats so close that the clicks would run into each other.

## 2026-12-26 12:34 PHT: The metronome's accents follow the time signature

**Status:** Still applies, except that beats very close together get no added clicks (2026-12-27 12:05).

- Correcting the time signature also changes which clicks are accented, not only the label.
- There is one click per count, counted from the first detected bar. For 6/8 and 12/8 the app adds two clicks inside each beat, unless the bars were heard in threes.
- Uncorrected songs keep the accents of the detected bars.

## 2026-12-26 12:15 PHT: The play bar shows the time signature

**Status:** Still applies, except that a correction now also changes the accents (2026-12-26 12:34).

- It comes from the most common number of detected beats per bar: 2 to 5 give /4, 6 and 7 give /8. The beat unit is assumed, not heard. No new model, and no rerun of old songs.
- It can be corrected by hand, and the correction is saved with the song.
- A correction changes only the label. The metronome's clicks and accents still follow the detected beats.
- Out of scope: time signatures that change within a song, and telling 6/8 or 12/8 by sound.

## 2026-12-25 12:02 PHT: A loop can be moved as a whole

- Dragging the shaded part moves it, and it keeps its number of beats. A drag that starts anywhere else still makes a new loop.
- ‹ and › buttons in the play bar move it by one beat, or by 0.1 s in a song without beats.

## 2026-12-25 11:40 PHT: Dragging over a waveform loops that part

- All stems repeat it, from beat to beat and at least one beat long. − and + buttons move each end by a beat, because on a long song a beat is only a pixel or so wide.
- Dragging no longer scrubs through the song. Clicks and the arrow keys seek; a click outside the loop ends it.
- Songs without beats loop without snapping, at least 0.5 s.
- The browser repeats the audio itself, so there is no gap. A 3 ms fade at both ends stops the pops, which most repeats of a bass had.
- The loop isn't saved, and downloads don't change. Out of scope: dragging a loop's edges, zooming, and exporting a loop.

## 2026-12-24 07:02 PHT: The web components have tests

- They use React Testing Library and jsdom, as dev dependencies of the web app only. Tests without components still run in Node.
- They look at what the page shows and does, by role and label, without snapshots. Only the mixer, the network and the browser APIs that jsdom lacks are faked.
- jsdom stays at version 29 for now, because newer ones need a newer Node 24 than 24.11.

## 2026-12-23 06:27 PHT: Songs can be deleted from the Library

- Finished and failed songs have a Delete button. After a confirm box, the song's whole folder is removed for good, with no trash or undo.
- Songs that are queued or being split can't be deleted.
- If a file is in use, the song stays in the list, and deleting it again finishes the job.
- Deleting the open song stops it first, and no other song opens in its place.
- Red now also marks a hovered Delete button. The confirm box has no red.

## 2026-12-23 06:02 PHT: Changing the BPM changes the song's speed

**Status:** Still applies, except that the detected beats are now evened out first (2026-12-27 12:05).

- The song and its clicks change speed together, and the pitch stays the same. The range is 50 to 150% of the detected BPM, and the speed is always shown, also at 100%.
- Clicks always follow the detected beats. The even clicks are gone.
- All stems play at one rate, and one pitch corrector (Signalsmith Stretch, MIT license, 80 ms blocks) works on their mix. One per stem would be heavier, and the stems could drift apart.
- Everything is heard 0.1 s after play, seek, mute or solo, also at 100%, so changing the speed never repeats or skips music. At 100% the sound itself is untouched.
- If the corrector doesn't load, the song plays at its own speed and the BPM can't be changed.
- The speed isn't saved, and downloads keep the original speed.

## 2026-12-23 05:23 PHT: The metronome's BPM can be changed

**Status:** Replaced by 2026-12-23 06:02, except for the controls, and that the change isn't saved.

- The BPM is adjusted with − and + buttons, the mouse wheel or by typing, from 30 to 300. It changes only the clicks, never the song's speed.
- A changed BPM gives even clicks from the last detected downbeat, accented by the song's usual beats per bar. The detected BPM, or the reset button, returns to the real beats.
- The change isn't saved, and ends when another song is opened.

## 2026-12-23 05:01 PHT: A metronome that follows the song's beats

**Status:** Still applies, except that the BPM can now be changed by hand (2026-12-23 05:23), and that the detected beats are evened out first (2026-12-27 12:05).

- Beat This! (MIT license) finds the beats in the full mix, after the guitar pass. It adds 1 to 2 seconds per song. The `[beats]` section of `worker/config.toml` turns it off.
- Clicks follow the real beat times, not a fixed BPM, so they stay with a drifting tempo. The BPM is only shown.
- A song without a clear beat still finishes, with the metronome disabled. `pnpm beats` adds beats to songs that were already split.
- The metronome is off by default, and mute and solo don't affect it.
- Out of scope: tempo change, a volume slider, count-in, manual BPM or tap, and clicks in downloads.

## 2026-12-23 04:30 PHT: A second model refines the guitar

After BS-Roformer-SW, becruily's small guitar model runs on guitar, keys and other together, and replaces only the guitar stem. It sounded less watery in a listening test. It adds about 1 minute per song at overlap 2. If it fails, the first guitar is kept. The `[guitar]` section of `worker/config.toml` turns it off.

## 2026-12-22 14:04 PHT: Amber waveforms and a red for mute

**Status:** Still applies, except that red also marks a hovered Delete button (2026-12-23 06:27).

- Every stem waveform is amber. Soloing no longer changes its color, and stems you can't hear are dimmed.
- Red `#D0604A` is a second accent, used only for mute. Solo stays amber.

## 2026-12-22 13:50 PHT: Synced mixer, waveforms, mute and solo in the Library

- All stems of a song play, pause and seek together on one Web Audio clock, from the existing MP3 previews.
- One song is open at a time. Opening another closes it and frees its memory.
- Each stem has its real waveform, plus mute and solo. Several stems can be soloed, and mute wins over solo.
- Volume sliders and looping are out of scope.

## 2026-12-22 13:50 PHT: Library and navigation layout

The navigation bar and the Library are at most 1100px wide, with the page links in the exact centre. Song rows are about 800px wide. Home and Split keep their full width.

## 2026-12-22 13:11 PHT: Keep a decision log

Project decisions are recorded in `LOGS.md` with a Philippine timestamp, a title and brief details. Entries before this one were filled in from past sessions, dated by when each decision was made.

## 2026-12-22 05:46 PHT: The Split link returns to the song in progress

Opening Split from the navigation shows the upload or song in progress. If several songs are waiting, it shows the one separating now. Once the song is finished and has been seen on the Done stage or opened in Library, the link goes back to an empty drop zone.

## 2026-12-22 05:38 PHT: Split is one page with stages

`/split` fades through drop, upload, loading, separating and done instead of using a page for each. The job id is in the address, so a refresh returns to the same song.

## 2026-12-22 05:36 PHT: Drop zone, finish button and moving waveform

- Files can be dropped only in the drop zone on `/split`.
- When separation finishes, a button leads to the Library. There is no automatic redirect.
- The hero waveform stays and reacts to the mouse.

## 2026-12-22 05:25 PHT: Separate pages for Home, Split and Library

The single page becomes Home (`/`), Split (`/split`) and Library (`/library`). On Home, a "Get started" button replaces the upload bar. The design stays consistent, and no extra features are added in this step.

## 2026-12-22 04:54 PHT: Commits use a private email

Commits to the public GitHub repo use the GitHub noreply address.

## 2026-12-22 04:45 PHT: Ignore local env, build and settings files

`.gitignore` also covers `.env.*` (except `.env.example`), `.claude/settings.local.json`, `*.tsbuildinfo` and `coverage/`.

## 2026-12-22 04:02 PHT: Dark editorial look, mixer features later

**Status:** The look stays. Mute, solo and waveforms were added on 2026-12-22 13:50. A red for mute was added on 2026-12-22 14:04.

The web app uses the "late-night listening room" look from `design/ui-sample.html`: near-black background, cream text, one amber accent, Bodoni Moda and Jost, thin lines. It ships with Part 1 features only. Mute, solo and waveforms come later.

## 2026-12-22 02:18 PHT: Overlap 2 for every song

Overlap 2 and 4 sounded almost the same in a listening test, so the faster one is used. A 4:35 song took about 3 minutes at overlap 2 and 6 minutes at overlap 4. There is no automatic switch to a lighter setting for long songs.

## 2026-12-22 02:02 PHT: Out-of-memory retry, 16-bit stems, no extra vocals model yet

- If the GPU runs out of memory, BS-Roformer-SW retries once with chunk size 128 instead of 256.
- Stems stay 16-bit WAV.
- A dedicated vocals model waits until the new model has been judged on its own: one change at a time.

## 2026-12-22 01:54 PHT: BS-Roformer-SW is the main model

**Status:** Still the main model. Since 2026-12-23 04:30, a second model refines its guitar.

It replaces `htdemucs_6s`, whose vocals and guitar sounded watery or metallic. It fits in 6 GB of VRAM at full precision. About 7 minutes of processing per song is acceptable. `htdemucs_6s` stays downloaded as a fallback, and the model is switched by hand in `worker/config.toml`.

## 2026-12-22 01:06 PHT: Progress and Demucs settings

- Progress shows stage updates plus a chunk-based percentage. The hook stays in one place, and if it fails the job continues with stage updates only.
- Demucs uses `shifts = 1` and segment 7, with segment 4 for the out-of-memory retry.

## 2026-12-22 00:59 PHT: Part 1 covers upload, split and listen only

The scope is reset to one goal: drop in a song, watch its progress, then play and download six stems.

- Uploads can be mp3, wav, flac, m4a or ogg, up to 150 MB (was 100 MB) and 10 minutes.
- Jobs run one at a time in an in-process queue.

## 2026-12-21 00:06 PHT: Speed control and BPM correction

**Status:** Not in the current app. Part 1 was scoped without it (2026-12-22 00:59).

Speed is a percentage that works even when no BPM is detected. A wrong BPM can be corrected by typing it, and a "Beat 1 here" button lines up the click.

## 2026-12-20 23:02 PHT: Changing the BPM changes the song's speed

**Status:** Not in the current app. Part 1 was scoped without it (2026-12-22 00:59).

Typing a BPM speeds up or slows down the song and keeps its pitch. The stretching happens live in the browser, so changes are immediate and the stems stay in sync.

## 2026-12-20 15:07 PHT: A separator first, with a few simple extras

**Status:** Part 1 was scoped without the extras (2026-12-22 00:59). The metronome was added on 2026-12-23 05:01, without manual BPM entry.

The extras are a metronome with automatic BPM detection and manual entry, stem lanes reordered by dragging, and skip buttons. Section export was dropped for now.

## 2026-12-20 14:36 PHT: Chain a RoFormer vocals model with htdemucs_6s

**Status:** Replaced by BS-Roformer-SW, a single model for all six stems (2026-12-22 01:54).

A RoFormer model would extract the vocals, then `htdemucs_6s` would split the rest.

## 2026-12-20 13:36 PHT: Name and first color palette

**Status:** The name stays. The colors were replaced by the dark editorial look (2026-12-22 04:02).

The app is called Banana Splitz, with `#1E1E1E` for the body and `#FFEE8C` for accents.

## 2026-12-20 13:29 PHT: Free software only

No paid services. Free and open-source tools only.

## 2026-12-20 13:18 PHT: Core architecture

- A pnpm monorepo: React web app, Hono API, shared zod schemas and a Python 3.11 worker using `audio-separator`.
- The API starts one worker process per job, and the web app polls for progress.
- Each job is a folder in `data/jobs/` with a `job.json`.
- Stems are WAV for download and 192 kbps MP3 for playback.
- Splits are kept until deleted by hand, and listed in a Library page.

## 2026-12-20 13:16 PHT: One user

This is a personal project with a single user, the owner. That removes accounts, per-user ownership and rate limits.

## 2026-12-20 13:14 PHT: Run and store everything on the owner's PC

Modal and other cloud hosting are out. Files are stored on the local disk.

## 2026-12-20 12:59 PHT: No database or authentication

Both were first put off until later. The single-user decision (2026-12-20 13:16) then removed the need for authentication.

## 2026-12-20 12:55 PHT: Six stems from uploaded files

The stems are vocals, drums, bass, guitar, keys and other. Songs come from file uploads only, with no YouTube or other links, and are converted to 44.1 kHz WAV before separation.
