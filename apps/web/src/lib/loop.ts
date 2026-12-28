/** A part of the song that repeats, in song seconds. */
export type Loop = { start: number; end: number };
export type LoopEdge = keyof Loop;

/** The mixer rounds a loop to whole samples, so a beat this close to an end, in seconds, is that end. */
export const SAME = 1e-4;
/** Beats closer together than this, in seconds, are a mistake of the detection. A loop that short would only buzz. */
const MIN_BEAT = 0.25;
/** Without beats: the shortest loop, and how far a step moves an end or the whole loop, in seconds. */
const MIN_FREE = 0.5;
const FREE_STEP = 0.1;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** Where a loop can start and end: on the beats, and at both ends of the song. null if there is nothing to snap to. */
export function snapPoints(beats: readonly number[] | undefined, duration: number): number[] | null {
  if (!beats?.length) return null;
  const points: number[] = [];
  for (const beat of beats) {
    if (beat < duration && beat - (points.at(-1) ?? -Infinity) >= MIN_BEAT) points.push(beat);
  }
  if ((points[0] ?? duration) >= MIN_BEAT) points.unshift(0);
  if (duration - points.at(-1)! >= MIN_BEAT) points.push(duration);
  return points.length < 2 ? null : points;
}

function nearest(points: readonly number[], seconds: number): number {
  let best = 0;
  points.forEach((point, i) => {
    if (Math.abs(point - seconds) < Math.abs(points[best]! - seconds)) best = i;
  });
  return best;
}

/** The loop for a drag between two places, in either direction. It is at least one beat long. */
export function loopBetween(a: number, b: number, points: readonly number[] | null, duration: number): Loop {
  const from = clamp(Math.min(a, b), 0, duration);
  const to = clamp(Math.max(a, b), 0, duration);
  if (!points) {
    const end = Math.min(duration, Math.max(to, from + MIN_FREE));
    return { start: Math.max(0, Math.min(from, end - MIN_FREE)), end };
  }
  let start = nearest(points, from);
  let end = nearest(points, to);
  if (start === end) {
    // Within one beat: take the beat that most of the drag is in.
    const before = end === points.length - 1 || (start > 0 && (from + to) / 2 < points[start]!);
    if (before) start--;
    else end++;
  }
  return { start: points[start]!, end: points[end]! };
}

/** Moves one end by `by` beats, or steps without beats. The loop keeps its shortest length and stays inside the song. */
export function moveEdge(loop: Loop, edge: LoopEdge, by: number, points: readonly number[] | null, duration: number): Loop {
  if (!points) {
    const to = loop[edge] + by * FREE_STEP;
    return edge === "start"
      ? { ...loop, start: clamp(to, 0, Math.max(0, loop.end - MIN_FREE)) }
      : { ...loop, end: clamp(to, Math.min(duration, loop.start + MIN_FREE), duration) };
  }
  const to = nearest(points, loop[edge]) + by;
  const other = nearest(points, loop[edge === "start" ? "end" : "start"]);
  const point = points[edge === "start" ? clamp(to, 0, other - 1) : clamp(to, other + 1, points.length - 1)];
  return point === undefined ? loop : { ...loop, [edge]: point };
}

/** Moves the whole loop by `by` beats, or steps without beats. It keeps its number of beats and stays inside the song. */
export function shiftLoop(loop: Loop, by: number, points: readonly number[] | null, duration: number): Loop {
  if (!points) {
    const seconds = clamp(by * FREE_STEP, -loop.start, duration - loop.end);
    return { start: loop.start + seconds, end: loop.end + seconds };
  }
  const last = points.length - 1;
  const start = Math.min(nearest(points, loop.start), last - 1);
  const end = Math.max(nearest(points, loop.end), start + 1);
  const beats = clamp(by, -start, last - end);
  return { start: points[start + beats]!, end: points[end + beats]! };
}

/** The whole loop after a drag of `seconds`, with its start on the nearest beat. */
export function dragLoop(loop: Loop, seconds: number, points: readonly number[] | null, duration: number): Loop {
  const by = points ? nearest(points, loop.start + seconds) - nearest(points, loop.start) : seconds / FREE_STEP;
  return shiftLoop(loop, by, points, duration);
}

/** Whether two loops are the same, apart from rounding. */
export function isSame(a: Loop, b: Loop): boolean {
  return Math.abs(a.start - b.start) <= SAME && Math.abs(a.end - b.end) <= SAME;
}

export function isInside(seconds: number, { start, end }: Loop): boolean {
  return seconds >= start && seconds < end;
}

/** `seconds`, or the start of the loop if that is outside of it. */
export function keepInside(seconds: number, loop: Loop): number {
  return isInside(seconds, loop) ? seconds : loop.start;
}

/** How many beats are heard in one pass. */
export function beatsIn({ start, end }: Loop, beats: readonly number[]): number {
  return beats.filter((beat) => beat >= start - SAME && beat < end - SAME).length;
}
