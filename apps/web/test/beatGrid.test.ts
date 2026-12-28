import type { Beats } from "@banana/shared";
import { describe, expect, it } from "vitest";
import { bpmRange, clickGrid, detectedGrid } from "../src/lib/beatGrid";

describe("detectedGrid", () => {
  it("clicks on every beat and accents the downbeats", () => {
    const { times, accents } = detectedGrid({ bpm: 60, beats: [1, 2, 3.1], downbeats: [2] });
    expect(times).toEqual([1, 2, 3.1]);
    expect([...accents]).toEqual([2]);
  });
});

describe("clickGrid", () => {
  /** A song with a beat every 0.6 s, whose bars are heard as `perBar` beats, after `pickup` beats. */
  function song(perBar: number, count = 24, pickup = 0): Beats {
    const beats = Array.from({ length: count }, (_, i) => i * 0.6);
    return { bpm: 100, beats, downbeats: beats.filter((_, i) => i >= pickup && (i - pickup) % perBar === 0) };
  }
  /** Which clicks are accented, by their number. */
  const accented = ({ times, accents }: ReturnType<typeof clickGrid>) => times.flatMap((t, i) => (accents.has(t) ? [i] : []));

  it("keeps the detected accents without a correction, or if it is the detected one", () => {
    const uneven: Beats = { ...song(4), downbeats: [0, 4, 8, 10, 14, 18].map((i) => i * 0.6) };
    expect(clickGrid(uneven, null)).toEqual(detectedGrid(uneven));
    expect(clickGrid(uneven, "4/4")).toEqual(detectedGrid(uneven));
  });

  it.each([
    ["2/4", [0, 2, 4, 6, 8, 10]],
    ["3/4", [0, 3, 6, 9]],
    ["5/4", [0, 5, 10]],
    ["7/8", [0, 7]],
  ] as const)("accents the first of each %s bar, on the same beats", (name, bars) => {
    const heard = song(4, 12);
    const grid = clickGrid(heard, name);
    expect(grid.times).toEqual(heard.beats);
    expect(accented(grid)).toEqual(bars);
  });

  it("counts from the first detected bar, also back from there", () => {
    expect(accented(clickGrid(song(4, 12, 1), "3/4"))).toEqual([1, 4, 7, 10]);
    expect(accented(clickGrid(song(4, 12, 5), "3/4"))).toEqual([2, 5, 8, 11]);
    expect(accented(clickGrid({ ...song(4, 7), downbeats: [] }, "3/4"))).toEqual([0, 3, 6]);
  });

  it("adds two clicks inside each big beat for 6/8 and 12/8, spread evenly", () => {
    const heard: Beats = { bpm: 100, beats: [0, 0.6, 1.26, 1.86, 2.46], downbeats: [0, 1.26, 2.46] };
    const { times } = clickGrid(heard, "6/8");
    [0, 0.2, 0.4, 0.6, 0.82, 1.04, 1.26, 1.46, 1.66, 1.86, 2.06, 2.26, 2.46].forEach((t, i) => expect(times[i]).toBeCloseTo(t, 9));
    expect(times).toHaveLength(13);
    expect(accented(clickGrid(heard, "6/8"))).toEqual([0, 6, 12]);
    expect(accented(clickGrid(song(4, 9), "12/8"))).toEqual([0, 12, 24]);
  });

  it("adds none if the small beats are what was heard", () => {
    for (const perBar of [3, 6]) {
      const heard = song(perBar);
      const grid = clickGrid(heard, "12/8");
      expect(grid.times).toEqual(heard.beats);
      expect(accented(grid)).toEqual([0, 12]);
    }
    expect(accented(clickGrid(song(3), "6/8"))).toEqual([0, 6, 12, 18]);
  });

  it("adds none between beats so close that the clicks would run into each other at the fastest speed", () => {
    // At 150%, three clicks in 0.21 s are 47 ms apart, and a click lasts 50 ms.
    const heard: Beats = { bpm: 100, beats: [0, 0.6, 0.81, 1.05, 1.65], downbeats: [0] };
    const { times, accents } = clickGrid(heard, "6/8");
    expect(times.filter((t) => t > 0.6 && t < 0.81)).toEqual([]);
    expect(times.filter((t) => t > 0.81 && t < 1.05)).toHaveLength(2);
    expect([...accents]).toEqual([0, 0.81, 1.65]);
  });

  it("adds none in a break without beats, and keeps counting after it", () => {
    const heard: Beats = { bpm: 100, beats: [0, 0.6, 1.2, 9, 9.6], downbeats: [0, 1.2, 9.6] };
    const { times, accents } = clickGrid(heard, "6/8");
    expect(times.filter((t) => t > 1.2 && t < 9)).toEqual([]);
    expect([...accents]).toEqual([0, 1.2, 9.6]);
  });

  it("adds them in a slower part and a slowing ending too, but not where a single beat is missing", () => {
    const fromGaps = (...gaps: number[]): Beats => {
      const beats = [0];
      for (const gap of gaps) beats.push(beats.at(-1)! + gap * 0.6);
      return { bpm: 100, beats, downbeats: [0] };
    };
    const usual = [1, 1, 1, 1, 1, 1, 1, 1];
    const clicks = (...gaps: number[]) => clickGrid(fromGaps(...gaps), "6/8").times.length;
    const slower = usual.map(() => 1.55);
    expect(clicks(...usual, ...slower, ...usual)).toBe(24 * 3 + 1);
    expect(clicks(...usual, 1.1, 1.25, 1.4, 1.6, 1.9)).toBe(13 * 3 + 1);
    expect(clicks(...usual, 2, ...usual)).toBe(17 * 3 + 1 - 2);
    expect(clicks(...usual, ...slower, 3.1, ...slower)).toBe(25 * 3 + 1 - 2);
  });
});

describe("bpmRange", () => {
  it("never leaves 50 to 150% of the exact tempo, though it takes whole BPMs", () => {
    expect(bpmRange(120)).toEqual({ min: 60, max: 180 });
    for (const bpm of [67.99, 93.01, 125.04, 129.98]) {
      const { min, max } = bpmRange(bpm);
      expect(min / bpm).toBeGreaterThanOrEqual(0.5);
      expect((min - 1) / bpm).toBeLessThan(0.5);
      expect(max / bpm).toBeLessThanOrEqual(1.5);
      expect((max + 1) / bpm).toBeGreaterThan(1.5);
    }
  });
});
