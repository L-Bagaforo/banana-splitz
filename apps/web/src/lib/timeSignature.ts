import type { Beats, TimeSignature } from "@banana/shared";

/** The beat unit can't be heard, so it goes by what is usual for that many beats. */
const NAMES: Readonly<Record<number, TimeSignature>> = { 2: "2/4", 3: "3/4", 4: "4/4", 5: "5/4", 6: "6/8", 7: "7/8" };

/** Named by the usual number of beats per bar. null if there is none, or it has no name. */
export function detectTimeSignature(beats: Beats): TimeSignature | null {
  return NAMES[usualBar(beats) ?? 0] ?? null;
}

/** The most common number of beats per bar, or null if it covers less than half of the bars. */
export function usualBar({ beats, downbeats }: Beats): number | null {
  const places = new Map(beats.map((time, i) => [time, i]));
  const starts = downbeats.flatMap((time) => places.get(time) ?? []);
  const counts = new Map<number, number>();
  for (let i = 1; i < starts.length; i++) {
    const length = starts[i]! - starts[i - 1]!;
    counts.set(length, (counts.get(length) ?? 0) + 1);
  }
  let usual = 0;
  let most = 0;
  for (const [length, count] of counts) {
    if (count > most) [usual, most] = [length, count];
  }
  return most > 0 && most * 2 >= starts.length - 1 ? usual : null;
}
