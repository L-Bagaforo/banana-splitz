# Time signature label

**Status:** approved 2026-12-26. Changed the same day: a correction also moves the metronome's accents.

## Why

To know how to count when playing along with a song.

## What it does

- The play bar shows the open song's time signature next to the BPM, e.g. `4/4`.
- Clicking it lists 2/4, 3/4, 4/4, 5/4, 6/8, 7/8 and 12/8, with the detected one marked. Picking one corrects the label.
- A correction is saved with the song and shown in amber. Picking the detected one removes it.
- With nothing detected, it shows `–/–`, and a time signature can still be picked.

## Detection

- Beats per bar = the most common number of beats between two downbeats in `beats.json`.
- 2, 3, 4 and 5 give /4; 6 and 7 give /8. Any other number, or one found in less than half of the bars, counts as not detected.
- Worked out in the web app, so songs that are already split need no rerun.

## Saving

- New job field `timeSignature`: one of the seven, or null for "use the detected one". It defaults to null, so existing jobs still load.
- New route `PATCH /jobs/:id` with `{ timeSignature }`, for finished songs only. An unknown value is refused.
- If saving fails, the label goes back to what it was and the page says so.

## Metronome

- Without a correction, accents follow the detected bars, as before.
- With one, every bar has as many clicks as the top number, and the first is accented. Bars are counted from the first detected one, so a missed beat shifts the accents after it.
- 6/8 and 12/8: each beat is taken as three counts, so two clicks are added inside it, but not in breaks without beats. If the bars were heard in threes, the beats already are the counts and none are added.

## Not included

- Time signatures that change within a song: the most common one is shown.
- Detecting 6/8 or 12/8 by sound. A 6/8 song heard as two big beats per bar shows 2/4 until corrected.

## Approaches

- **Beat count plus a correction by hand (picked).** Small, and any mistake is fixed once. The beat unit is assumed, not heard.
- **Beat count only.** Smallest, but a wrong label stays wrong.
- **Also listen for halves or thirds between beats.** Finds more 6/8 songs, but takes new audio analysis and a rerun of old songs, and mistakes swung 4/4 for 12/8.
- For a correction, **label only** was picked first, then replaced by **moving the accents too**, so the accent lands on the "1" that is counted.
- For 6/8 and 12/8, **one click per count (picked)** over accents on the big beats only, which is calmer but leaves the small beats to the player.

## Left to the builder

The list's exact look (existing theme tokens, usable by keyboard and on phones), the error text, and where the code goes. Tests cover the detection rule, the route, old jobs without the field, and the label.
