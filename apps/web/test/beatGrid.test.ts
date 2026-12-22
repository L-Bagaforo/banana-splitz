import { describe, expect, it } from "vitest";
import { bpmRange, detectedGrid } from "../src/lib/beatGrid";

describe("detectedGrid", () => {
  it("clicks on every beat and accents the downbeats", () => {
    const { times, accents } = detectedGrid({ bpm: 60, beats: [1, 2, 3.1], downbeats: [2] });
    expect(times).toEqual([1, 2, 3.1]);
    expect([...accents]).toEqual([2]);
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
