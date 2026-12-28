import type { Beats, TimeSignature } from "@banana/shared";
import { detectTimeSignature, usualBar } from "./timeSignature";

/** The slowest and fastest speed, as a share of the song's own. */
const MIN_RATE = 0.5;
const MAX_RATE = 1.5;
/** A gap between beats longer than this many of those around it is a break, which gets no added clicks. */
const BREAK = 1.5;
/** Seconds. Clicks that come faster than this would run into each other. */
export const CLICK_LENGTH = 0.05;

/** Times of the clicks in song seconds, ascending, and which of them are accented. */
export type Grid = { times: readonly number[]; accents: ReadonlySet<number> };

export function detectedGrid({ beats, downbeats }: Beats): Grid {
  return { times: beats, accents: new Set(downbeats) };
}

/**
 * The clicks for the user's time signature: one per count, with the first of each bar accented. The bars are counted from
 * the first detected one. Without a correction, the detected bars are kept as they are.
 */
export function clickGrid(beats: Beats, correction: TimeSignature | null): Grid {
  if (correction === null || correction === detectTimeSignature(beats)) return detectedGrid(beats);
  const perBar = Number(correction.split("/")[0]);
  // 6/8 and 12/8 are usually heard as big beats of three counts each, unless the bars were heard in threes.
  const big = (correction === "6/8" || correction === "12/8") && (usualBar(beats) ?? 1) % 3 !== 0;
  const perBeat = big ? 3 : 1;
  const first = Math.max(0, beats.beats.indexOf(beats.downbeats[0] ?? 0));
  const times: number[] = [];
  const accents = new Set<number>();
  const gaps = beats.beats.slice(1).map((time, i) => time - beats.beats[i]!);
  /** The usual gap just before or after this one, whichever is longer. So the tempo may change here. */
  const around = (i: number) => Math.max(...[gaps.slice(Math.max(0, i - 3), i), gaps.slice(i + 1, i + 4)].map((near) => near.toSorted((a, b) => a - b)[near.length >> 1] ?? 0)) || 60 / beats.bpm;
  beats.beats.forEach((time, i) => {
    times.push(time);
    if (((i - first) * perBeat) % perBar === 0) accents.add(time);
    const gap = gaps[i] ?? Infinity;
    if (gap > BREAK * around(i) || gap / perBeat / MAX_RATE < CLICK_LENGTH) return;
    for (let count = 1; count < perBeat; count++) times.push(time + (gap * count) / perBeat);
  });
  return { times, accents };
}

/** The whole BPMs that stay within the slowest and fastest speed of a song detected at `bpm`. */
export function bpmRange(bpm: number): { min: number; max: number } {
  return { min: Math.ceil(bpm * MIN_RATE), max: Math.floor(bpm * MAX_RATE) };
}
