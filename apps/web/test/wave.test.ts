import { describe, expect, it } from "vitest";
import { normalize, peakBetween, readPeaks, type Audio } from "../src/lib/wave";

/** One second at 4000 Hz per channel, silent except for the given stretches. */
function audio(...channels: { from: number; to: number; level: number }[]): Audio {
  const data = channels.map(({ from, to, level }) => new Float32Array(4000).fill(level, from, to));
  return { length: 4000, sampleRate: 4000, numberOfChannels: data.length, getChannelData: (c) => data[c]! } as Audio;
}

describe("waveforms", () => {
  it("puts sound where it is in the song, from every channel", () => {
    const peaks = readPeaks(audio({ from: 1000, to: 2000, level: 0.5 }, { from: 3000, to: 4000, level: -0.25 }), 1, 4);
    expect([...peaks]).toEqual([0, 0.5, 0, 0.25]);
  });

  it("leaves the end empty when a stem is shorter than the song", () => {
    expect([...readPeaks(audio({ from: 0, to: 4000, level: 1 }), 2, 4)]).toEqual([1, 1, 0, 0]);
  });

  it("scales all stems by the loudest one, and leaves silence alone", () => {
    const loud = new Float32Array([0, 0.5]);
    const quiet = new Float32Array([0.25, 0]);
    normalize([loud, quiet]);
    expect([...loud, ...quiet]).toEqual([0, 1, 0.5, 0]);
    const silent = new Float32Array(2);
    normalize([silent]);
    expect([...silent]).toEqual([0, 0]);
  });

  it("keeps the highest peak when one bar covers several slices", () => {
    const peaks = new Float32Array([0, 1, 0, 0.5]);
    expect(peakBetween(peaks, 0, 0.5)).toBe(1);
    expect(peakBetween(peaks, 0.5, 1)).toBe(0.5);
    expect(peakBetween(peaks, 0.75, 0.76)).toBe(0.5);
  });
});
