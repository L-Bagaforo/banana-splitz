import type { Beats } from "@banana/shared";

export const MIN_BPM = 30;
export const MAX_BPM = 300;

/** Times of the clicks in song seconds, ascending, and which of them are accented. */
export type Grid = { times: readonly number[]; accents: ReadonlySet<number> };

export function detectedGrid({ beats, downbeats }: Beats): Grid {
  return { times: beats, accents: new Set(downbeats) };
}

/**
 * Even clicks at `bpm`, counted from the last detected downbeat at or before `position`.
 * With none before it, they are counted back from the first downbeat.
 */
export function evenGrid(beats: Beats, bpm: number, position: number, duration: number): Grid {
  const { downbeats } = beats;
  const start = downbeats.findLast((t) => t <= position) ?? downbeats[0] ?? beats.beats[0] ?? 0;
  const gap = 60 / bpm;
  const perBar = beatsPerBar(beats);
  const times: number[] = [];
  const accents = new Set<number>();
  // Multiplied rather than added up, so rounding errors don't grow along the song.
  for (let i = -Math.floor(start / gap); start + i * gap < duration; i++) {
    const time = start + i * gap;
    times.push(time);
    if (i % perBar === 0) accents.add(time);
  }
  return { times, accents };
}

/** The most common number of beats from one downbeat to the next, or 4 if there is no full bar. */
export function beatsPerBar({ beats, downbeats }: Beats): number {
  const counts = new Map<number, number>();
  let usual = 4;
  for (let i = 1; i < downbeats.length; i++) {
    const length = beats.indexOf(downbeats[i]!) - beats.indexOf(downbeats[i - 1]!);
    const count = (counts.get(length) ?? 0) + 1;
    counts.set(length, count);
    if (length > 0 && count > (counts.get(usual) ?? 0)) usual = length;
  }
  return usual;
}
