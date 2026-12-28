import type { Beats } from "@banana/shared";
import { usualBar } from "./timeSignature";

/** How far a beat may be from where the pulse puts it, in usual beats. */
const TOLERANCE = 0.2;
/** The same for the first and the last gap of a steady part, so that a beat that only happens to be near stays out. */
const EDGE_TOLERANCE = 0.1;
/** This many steady gaps in a row make a steady part. */
const STEADY = 4;
/** With this many, it is certain enough to go on with its pulse where no beat can be heard. */
const CERTAIN = 16;
/** A gap of more beats than this is a break, which isn't filled. */
const LONGEST_GAP = 4;
/** Over more beats than this, most of the detected ones must be on the pulse. Otherwise the tempo may really be another one. */
const SHORT = 8;
/** The pulse goes on at the pace of up to this many beats before. */
const PACE = 32;

/** Up to `end`, the bars after the beat at `start` are counted, because the detected ones can't be trusted there. */
type Counted = { start: number; end: number };

/**
 * Evens out the places where the detector lost the pulse:
 * - Where it took hits between the beats for beats, as in a drum fill, or missed some, the beats on the pulse stay, the
 *   others go, and missing ones are filled in.
 * - Where there is no beat to hear, as with vocals only, its beats are noise. There the pulse of the steady part before
 *   goes on, until a long steady part follows or to the end.
 * Other places are left as detected, because the tempo may really change there.
 */
export function evenBeats(song: Beats): Beats {
  const { bpm, beats } = song;
  const usual = 60 / bpm;
  const even: number[] = [];
  const counted: Counted[] = [];
  /** The place of the last beat of the steady part before, or -1 at the start. */
  let from = -1;
  let certain = false;
  /** Since `from`, only noise was heard. */
  let lost = false;

  for (const [start, end] of steadyParts(beats, usual)) {
    const long = end - start >= CERTAIN;
    let between: number[] | null = null;
    if (from >= 0) {
      const heard = beats.slice(from, start + 1);
      const length = (beats[start]! - beats[from]!) / usual;
      between = bridge(heard, usual);
      lost ||= certain && isNoise(heard, usual) && (length >= SHORT || !between);
      if (lost) {
        // A few regular gaps can be noise as well.
        if (!long) continue;
        between = spread(beats[from]!, beats[start]!, Math.max(1, Math.round(length)));
        counted.push({ start: beats[from]!, end: beats[start]! });
      }
    }
    even.push(...(between ?? beats.slice(from + 1, start)), ...beats.slice(start, end + 1));
    from = end;
    certain ||= long;
    lost = false;
  }

  const last = beats.at(-1)!;
  if (from >= 0 && (lost || (certain && isNoise(beats.slice(from), usual)))) {
    counted.push({ start: beats[from]!, end: Infinity });
    const pace = paceAtEnd(even, usual);
    for (let i = 1; beats[from]! + i * pace <= last + TOLERANCE * pace; i++) even.push(beats[from]! + i * pace);
  } else {
    even.push(...beats.slice(from + 1));
  }

  if (even.length === beats.length && even.every((time, i) => time === beats[i])) return song;
  return { bpm, beats: even, downbeats: evenBars(song, even, counted) };
}

/** The first and last beat of each run of steady gaps, as places in `beats`. */
function steadyParts(beats: readonly number[], usual: number): [start: number, end: number][] {
  const parts: [number, number][] = [];
  const offEdge = (gap: number) => Math.abs(gap / usual - 1) > EDGE_TOLERANCE;
  let start = 0;
  for (let i = 1; i <= beats.length; i++) {
    if (i < beats.length && onPulse(beats[i]! - beats[i - 1]!, usual) === 1) continue;
    let end = i - 1;
    while (start < end && offEdge(beats[start + 1]! - beats[start]!)) start++;
    while (start < end && offEdge(beats[end]! - beats[end - 1]!)) end--;
    if (end - start >= STEADY) parts.push([start, end]);
    start = i;
  }
  return parts;
}

/** Whether these are too many beats for the pulse, and without a tempo of their own. */
function isNoise(heard: readonly number[], usual: number): boolean {
  const gaps = heard.slice(1).map((time, i) => time - heard[i]!);
  if (gaps.length < STEADY) return false;
  const typical = gaps.toSorted((a, b) => a - b)[gaps.length >> 1]!;
  const alike = gaps.filter((gap) => Math.abs(gap / typical - 1) <= TOLERANCE).length;
  return typical < (1 - TOLERANCE) * usual && alike < 0.75 * gaps.length;
}

/** The beats between the first and the last of `heard`, without those two. null if the pulse doesn't lead from one to the other. */
function bridge(heard: readonly number[], usual: number): number[] | null {
  const even: number[] = [];
  let last = heard[0]!;
  let kept = 0;
  for (const time of heard.slice(1)) {
    const count = onPulse(time - last, usual);
    if (count === null) continue;
    even.push(...spread(last, time, count), time);
    last = time;
    kept++;
  }
  // The last beat itself was the final one kept.
  even.pop();
  kept--;
  const inside = heard.length - 2;
  if (last !== heard.at(-1) || (even.length >= SHORT && kept * 2 <= inside)) return null;
  return even;
}

/** The beats that divide the time between two others into `count` equal gaps. */
function spread(start: number, end: number, count: number): number[] {
  return Array.from({ length: count - 1 }, (_, i) => start + ((end - start) * (i + 1)) / count);
}

/** How many usual beats a gap has, or null if that isn't a whole number, or is too long to be anything but a break. */
function onPulse(gap: number, usual: number): number | null {
  const count = Math.round(gap / usual);
  return count >= 1 && count <= LONGEST_GAP && Math.abs(gap / usual - count) <= TOLERANCE ? count : null;
}

/** The average of the last gaps, back to the first one that isn't steady. */
function paceAtEnd(beats: readonly number[], usual: number): number {
  const end = beats.length - 1;
  let start = end;
  while (start > 0 && end - start < PACE && onPulse(beats[start]! - beats[start - 1]!, usual) === 1) start--;
  return (beats[end]! - beats[start]!) / (end - start);
}

/**
 * The downbeats for the evened beats: the detected ones, without those whose beat is gone. Where the bars are counted, or
 * filling in beats made one bar into several, new ones start after the usual number of beats.
 */
function evenBars(song: Beats, even: readonly number[], counted: readonly Counted[]): number[] {
  const places = new Map(even.map((time, i) => [time, i]));
  const bar = usualBar(song);
  if (bar === null) return song.downbeats.filter((time) => places.has(time));

  const isCounted = (time: number) => counted.some(({ start, end }) => time > start && time < end);
  const detected = new Set(song.beats);
  const starts = song.downbeats.filter((time) => places.has(time) && !isCounted(time)).map((time) => places.get(time)!);
  return starts
    .flatMap((start, i) => {
      const next = starts[i + 1] ?? even.length;
      const inside = even.slice(start + 1, next);
      const several = i + 1 < starts.length && (next - start) % bar === 0 && inside.some((time) => !detected.has(time));
      const count = several || inside.some(isCounted) ? Math.ceil((next - start) / bar) : 1;
      return Array.from({ length: count }, (_, n) => start + n * bar);
    })
    .map((place) => even[place]!);
}
