import type { Beats } from "@banana/shared";

/** The slowest and fastest speed, as a share of the song's own. */
const MIN_RATE = 0.5;
const MAX_RATE = 1.5;

/** Times of the clicks in song seconds, ascending, and which of them are accented. */
export type Grid = { times: readonly number[]; accents: ReadonlySet<number> };

export function detectedGrid({ beats, downbeats }: Beats): Grid {
  return { times: beats, accents: new Set(downbeats) };
}

/** The whole BPMs that stay within the slowest and fastest speed of a song detected at `bpm`. */
export function bpmRange(bpm: number): { min: number; max: number } {
  return { min: Math.ceil(bpm * MIN_RATE), max: Math.floor(bpm * MAX_RATE) };
}
