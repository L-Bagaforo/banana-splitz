import { describe, expect, it } from "vitest";
import { beatsPerBar, evenGrid } from "../src/lib/beatGrid";

/** A waltz at 60 BPM that starts at 2 s, with one odd bar. */
const beats = Array.from({ length: 20 }, (_, i) => 2 + i);
const waltz = { bpm: 60, beats, downbeats: [2, 5, 8, 10, 13, 16, 19] };

describe("beatsPerBar", () => {
  it("takes the usual bar, and 4 when there is no full one", () => {
    expect(beatsPerBar(waltz)).toBe(3);
    expect(beatsPerBar({ ...waltz, downbeats: [2] })).toBe(4);
    expect(beatsPerBar({ ...waltz, downbeats: [] })).toBe(4);
  });
});

describe("evenGrid", () => {
  it("starts on the last downbeat at or before the position", () => {
    for (const position of [8, 9.9]) {
      const { times, accents } = evenGrid(waltz, 90, position, 20);
      expect(times).toContain(8);
      expect(times.filter((t) => t >= 8).slice(0, 3)).toEqual([8, 8 + 2 / 3, 8 + 4 / 3]);
      expect([...accents].filter((t) => t >= 8).slice(0, 3)).toEqual([8, 10, 12]);
    }
  });

  it("counts back from the first downbeat when none came before", () => {
    const { times, accents } = evenGrid(waltz, 120, 0, 4);
    expect(times).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    expect([...accents]).toEqual([0.5, 2, 3.5]);
  });

  it("stays inside the song, even at the end of a long one", () => {
    const { times } = evenGrid(waltz, 300, 2, 600);
    expect(times[0]).toBeGreaterThanOrEqual(0);
    expect(times.at(-1)).toBeLessThan(600);
    expect(times.at(-1)! - times.at(-2)!).toBeCloseTo(0.2, 9);
  });
});
