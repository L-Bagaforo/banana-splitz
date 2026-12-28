import type { Beats } from "@banana/shared";
import { describe, expect, it } from "vitest";
import { detectTimeSignature } from "../src/lib/timeSignature";

/** A song with a beat every half second, and bars of these lengths. */
function song(...bars: number[]): Beats {
  const starts = bars.reduce((at, length) => [...at, at.at(-1)! + length], [0]);
  return { bpm: 120, beats: Array.from({ length: starts.at(-1)! + 1 }, (_, i) => i / 2), downbeats: starts.map((i) => i / 2) };
}

describe("detectTimeSignature", () => {
  it.each([
    [2, "2/4"],
    [3, "3/4"],
    [4, "4/4"],
    [5, "5/4"],
    [6, "6/8"],
    [7, "7/8"],
  ])("names bars of %i beats %s", (length, name) => {
    expect(detectTimeSignature(song(length, length, length))).toBe(name);
  });

  it("goes by the most common bar", () => {
    expect(detectTimeSignature(song(2, 4, 4, 3, 4))).toBe("4/4");
  });

  it("needs that bar in at least half of the song", () => {
    expect(detectTimeSignature(song(4, 4, 3, 2))).toBe("4/4");
    expect(detectTimeSignature(song(4, 4, 3, 2, 5))).toBeNull();
  });

  it.each([1, 8, 12])("doesn't name bars of %i beats", (length) => {
    expect(detectTimeSignature(song(length, length, length))).toBeNull();
  });

  it("doesn't fall back to a less common bar", () => {
    expect(detectTimeSignature(song(1, 1, 1, 4, 4))).toBeNull();
  });

  it("needs a whole bar", () => {
    expect(detectTimeSignature({ bpm: 120, beats: [0, 0.5, 1], downbeats: [] })).toBeNull();
    expect(detectTimeSignature({ bpm: 120, beats: [0, 0.5, 1], downbeats: [0.5] })).toBeNull();
  });
});
