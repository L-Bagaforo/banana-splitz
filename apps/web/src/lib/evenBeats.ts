import type { Beats } from "@banana/shared";
import { usualBar } from "./timeSignature";

/** How far a gap or a beat may be from what is expected, in beats. */
const TOLERANCE = 0.2;
/** The same for the first and the last gap of a steady part, so that a beat that only happens to be near stays out. */
const EDGE_TOLERANCE = 0.1;
/** The same for the average beat of a long bridge. Random hits are further off. */
const BRIDGE_TOLERANCE = 0.05;
/** This many steady gaps in a row make a steady part. */
const STEADY = 4;
/** With this many, a part is certain: it isn't noise, it may have a tempo of its own, and its pulse can go on after it. */
const CERTAIN = 16;
/** A gap of more beats than this is a break, which isn't filled. */
const LONGEST_GAP = 4;
/** From this many beats on, a bridge needs enough beats that were really heard. */
const LONG = 8;
/** The pace at an edge of a part is that of its last few gaps, averaged over up to `PACE` gaps like them. */
const LAST_FEW = 8;
const PACE = 32;

/** A part whose beats are right, with its first and last beat. */
type Part = {
  /** The places of its first and last beat among the detected ones. */
  start: number;
  end: number;
  beats: number[];
  /** How many of its gaps were heard as steady. */
  steady: number;
};
/** Between these times, the bars are counted, because the detected ones can't be trusted there. */
type Counted = { start: number; end: number };

/**
 * Evens out the places where the detector lost the pulse:
 * - Where it took hits between the beats for beats, as in a drum fill, or missed some, the beats on the pulse stay, the
 *   others go, and missing ones are filled in.
 * - Where there is no beat to hear, as with vocals only, its beats are noise. There the pulse of the part before goes on,
 *   until a certain part follows or to the end.
 * Other places are left as detected, because the tempo may really change there.
 */
export function evenBeats(song: Beats): Beats {
  const { bpm, beats } = song;
  const even: number[] = [];
  const counted: Counted[] = [];
  let last: Part | null = null;
  let certain = false;
  /** Since the last part, only noise was heard. */
  let lost = false;

  for (const part of joinParts(steadyParts(beats, 60 / bpm), beats)) {
    const isCertain = part.steady >= CERTAIN;
    if (last) {
      const heard = beats.slice(last.end, part.start + 1);
      lost ||= certain && isNoise(heard, paceAtEnd(last.beats));
      if (lost) {
        // A few regular gaps can be noise as well.
        if (!isCertain) continue;
        const [from, to] = [beats[last.end]!, beats[part.start]!];
        even.push(...spread(from, to, Math.max(1, Math.round((to - from) / paceBetween(last, part)))));
        counted.push({ start: from, end: to });
      } else {
        even.push(...heard.slice(1, -1));
      }
    } else {
      even.push(...beats.slice(0, part.start));
    }
    even.push(...(even.at(-1) === part.beats[0] ? part.beats.slice(1) : part.beats));
    last = part;
    certain ||= isCertain;
    lost = false;
  }

  if (last && (lost || (certain && isNoise(beats.slice(last.end), paceAtEnd(last.beats))))) {
    const from = beats[last.end]!;
    const pace = paceAtEnd(last.beats);
    for (let i = 1; from + i * pace <= beats.at(-1)! + TOLERANCE * pace; i++) even.push(from + i * pace);
    counted.push({ start: from, end: Infinity });
  } else {
    even.push(...beats.slice(last ? last.end + 1 : 0));
  }

  if (even.length === beats.length && even.every((time, i) => time === beats[i])) return song;
  return { bpm, beats: even, downbeats: evenBars(song, even, counted) };
}

/** The runs of steady gaps: those of about a usual beat, and the certain ones with a tempo of their own. */
function steadyParts(beats: readonly number[], usual: number): Part[] {
  const gaps = beats.slice(1).map((time, i) => time - beats[i]!);
  const parts: Part[] = [];
  for (let from = 0; from < gaps.length; ) {
    let to = from;
    const first = gaps.slice(from, from + CERTAIN);
    if (first.length === CERTAIN && first.every((gap) => isNear(gap, median(first), TOLERANCE)) && !isOtherCount(median(first), usual)) {
      to += CERTAIN;
      while (to < gaps.length && isNear(gaps[to]!, median(gaps.slice(to - CERTAIN, to)), TOLERANCE)) to++;
    } else {
      while (to < gaps.length && isNear(gaps[to]!, usual, TOLERANCE)) to++;
    }
    let [start, end] = [from, to];
    const [startPace, endPace] = [median(gaps.slice(start, end).slice(0, LAST_FEW)), median(gaps.slice(start, end).slice(-LAST_FEW))];
    while (start < end && !isNear(gaps[start]!, startPace, EDGE_TOLERANCE)) start++;
    while (start < end && !isNear(gaps[end - 1]!, endPace, EDGE_TOLERANCE)) end--;
    if (end - start >= STEADY) parts.push({ start, end, beats: beats.slice(start, end + 1), steady: end - start });
    from = Math.max(to, from + 1);
  }
  return parts;
}

/** Whether these gaps are every second beat or so, or the halves or thirds of beats, and not a tempo of their own. */
function isOtherCount(gap: number, usual: number): boolean {
  return [1 / 3, 1 / 2, 2, 3, 4].some((count) => isNear(gap, count * usual, EDGE_TOLERANCE));
}

/** Makes one part of neighbours if the beats between them lead from one to the other. */
function joinParts(parts: readonly Part[], beats: readonly number[]): Part[] {
  const joined: Part[] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    const between = last && bridge(beats.slice(last.end, part.start + 1), paceBetween(last, part));
    if (!last || !between) {
      joined.push(part);
      continue;
    }
    const rest = last.end === part.start ? part.beats.slice(1) : part.beats;
    joined[joined.length - 1] = { start: last.start, end: part.end, beats: [...last.beats, ...between, ...rest], steady: last.steady + part.steady };
  }
  return joined;
}

/**
 * The beats between the first and the last of `heard`, without those two: the heard ones on the pulse, and new ones where
 * some are missing. null if the pulse doesn't lead from one to the other, or if it is only a guess that it does.
 */
function bridge(heard: readonly number[], pace: number): number[] | null {
  const end = heard.at(-1)!;
  const even: number[] = [];
  let last = heard[0]!;
  let kept = 0;
  let off = 0;
  while (last < end) {
    let next: number | undefined;
    let count = 0;
    while (next === undefined && count < LONGEST_GAP) {
      const place = last + ++count * pace;
      const near = heard.filter((time) => time > last && Math.abs(time - place) <= TOLERANCE * pace);
      next = near.includes(end) ? end : near.toSorted((a, b) => Math.abs(a - place) - Math.abs(b - place))[0];
    }
    if (next === undefined) return null;
    even.push(...spread(last, next, count), next);
    off += Math.abs((next - last) / pace - count);
    last = next;
    kept++;
  }
  if (heard.length < 2) return even;
  // The last beat itself was the final one kept.
  even.pop();
  const inside = kept - 1;
  const enough = inside * 2 > heard.length - 2 || inside * 2 > even.length;
  return even.length < LONG || (enough && off / kept <= BRIDGE_TOLERANCE) ? even : null;
}

/** Whether these are too many beats for the pulse, and without a tempo of their own. */
function isNoise(heard: readonly number[], pace: number): boolean {
  const gaps = heard.slice(1).map((time, i) => time - heard[i]!);
  if (gaps.length < STEADY) return false;
  const typical = median(gaps);
  const alike = gaps.filter((gap) => isNear(gap, typical, TOLERANCE)).length;
  return typical < (1 - TOLERANCE) * pace && alike < 0.75 * gaps.length;
}

/** The beats that divide the time between two others into `count` equal gaps. */
function spread(start: number, end: number, count: number): number[] {
  return Array.from({ length: count - 1 }, (_, i) => start + ((end - start) * (i + 1)) / count);
}

/** The pace between two parts. If the second one has another tempo, that of the first goes on. */
function paceBetween(before: Part, after: Part): number {
  const pace = paceAtEnd(before.beats);
  const next = paceAtEnd(after.beats.toReversed());
  return isNear(next, pace, TOLERANCE) ? (pace + next) / 2 : pace;
}

/** The length of a beat at the end of a part. Also works backwards. */
function paceAtEnd(beats: readonly number[]): number {
  const gaps = beats.slice(-PACE - 1).flatMap((time, i, list) => (i ? [Math.abs(time - list[i - 1]!)] : []));
  const typical = median(gaps.slice(-LAST_FEW));
  const other = gaps.findLastIndex((gap) => !isNear(gap, typical, EDGE_TOLERANCE));
  const alike = gaps.slice(other + 1);
  return alike.length < STEADY ? typical : alike.reduce((sum, gap) => sum + gap, 0) / alike.length;
}

function isNear(gap: number, expected: number, tolerance: number): boolean {
  return Math.abs(gap / expected - 1) <= tolerance;
}

function median(values: readonly number[]): number {
  return values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0;
}

/**
 * The downbeats for the evened beats: the detected ones, without those whose beat is gone. Where the bars are counted, or
 * filling in beats made one bar into several, new ones start after the usual number of beats.
 */
function evenBars(song: Beats, even: readonly number[], counted: readonly Counted[]): number[] {
  const isCounted = (time: number) => counted.some(({ start, end }) => time > start && time < end);
  const trusted = song.downbeats.filter((time) => !isCounted(time));
  const places = new Map(even.map((time, i) => [time, i]));
  const starts = trusted.flatMap((time) => places.get(time) ?? []);
  const bar = usualBar({ ...song, downbeats: trusted });
  if (bar === null) return starts.map((place) => even[place]!);

  const detected = new Set(song.beats);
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
