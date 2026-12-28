import type { Beats } from "@banana/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchBeats } from "../src/lib/api";
import { evenBeats } from "../src/lib/evenBeats";

/** Beats from the gaps between them, in usual beats of 0.6 s. Every fourth of the first eight is a downbeat. */
function heard(...gaps: number[]): Beats {
  const beats = [0];
  for (const gap of gaps) beats.push(beats.at(-1)! + gap * 0.6);
  return { bpm: 100, beats, downbeats: [beats[0]!, beats[4]!] };
}
const steady = (count: number, gap = 1) => Array.from({ length: count }, () => gap);
/** The gaps between the beats, in usual beats. */
const gaps = ({ beats }: Beats) => beats.slice(1).map((time, i) => Number(((time - beats[i]!) / 0.6).toFixed(2)));

describe("evenBeats", () => {
  it("leaves a steady song as it is, also if its tempo drifts a little", () => {
    for (const song of [heard(...steady(20)), heard(...steady(8), ...steady(8, 1.1), ...steady(8, 0.9))]) expect(evenBeats(song)).toBe(song);
  });

  it("drops a beat heard halfway between two", () => {
    expect(gaps(evenBeats(heard(...steady(8), 0.5, 0.5, ...steady(8))))).toEqual(steady(17));
  });

  it("fills in missed beats, evenly between the ones around them", () => {
    expect(gaps(evenBeats(heard(...steady(8), 2, 2, 3.06, ...steady(8))))).toEqual([...steady(12), 1.02, 1.02, 1.02, ...steady(8)]);
  });

  it("gets a drum fill right, whose hits between the beats were heard as beats", () => {
    // From a real song at 86 BPM.
    const before = [82.59, 83.28, 83.99, 84.68, 85.38, 86.08];
    const after = [90.26, 90.96, 91.66, 92.36, 93.06];
    const fill = [86.78, 87.83, 88.17, 88.52, 89.24, 89.56];
    const song = { bpm: 86.01, beats: [...before, ...fill, ...after], downbeats: [83.99, 86.78, 89.24, 89.56, 92.36] };
    const { beats, downbeats, bpm } = evenBeats(song);
    expect(beats.map((t) => Number(t.toFixed(6)))).toEqual([...before, 86.78, 87.475, 88.17, 88.865, 89.56, ...after]);
    expect(downbeats).toEqual([83.99, 86.78, 89.56, 92.36]);
    expect(bpm).toBe(86.01);
  });

  it("only drops a downbeat together with its beat", () => {
    const song = heard(...steady(8), 0.5, 0.5, ...steady(8));
    song.downbeats = [song.beats[8]!, song.beats[9]!, song.beats[10]!];
    expect(evenBeats(song).downbeats).toEqual([song.beats[8], song.beats[10]]);
  });

  it.each([
    ["a pause that isn't a whole number of beats", [2.5]],
    ["beats that don't meet the pulse again", [0.5, 0.5, 0.5]],
    ["a long break without beats", [13]],
    ["a slower part", steady(16, 1.25)],
    ["a much slower part", steady(16, 1.5)],
    ["a faster part", steady(16, 0.75)],
  ])("leaves %s as it was heard", (_, middle) => {
    for (const around of [8, 20]) {
      const song = heard(...steady(around), ...middle, ...steady(around));
      expect(evenBeats(song)).toEqual(song);
    }
  });

  it("still evens out other places if one is left alone", () => {
    const song = heard(...steady(8), 2.5, ...steady(8), 0.5, 0.5, ...steady(8));
    expect(gaps(evenBeats(song))).toEqual([...steady(8), 2.5, ...steady(17)]);
  });

  it("leaves the start and the end, which have a steady beat on one side only", () => {
    const song = heard(0.5, 0.5, 2, ...steady(8), 2, 0.5, 0.5);
    expect(evenBeats(song)).toEqual(song);
  });

  it("leaves a song without a steady beat, or with next to no beats", () => {
    for (const song of [heard(1, 0.5, 2, 0.5, 1, 1.5, 0.5), heard(1, 0.5, 0.5), { bpm: 100, beats: [], downbeats: [] }]) expect(evenBeats(song)).toEqual(song);
  });
});

describe("evenBeats without a beat to hear, such as with vocals only", () => {
  /** Much like the gaps heard in the vocals at the end of a real song. 12.2 beats long. */
  const NOISE = [0.64, 0.3, 0.76, 0.72, 0.26, 0.33, 0.57, 0.48, 0.59, 0.39, 0.31, 0.43, 0.38, 0.52, 0.41, 0.73, 0.3, 0.33, 0.38, 0.46, 0.35, 0.24, 0.28, 0.5, 0.5, 1];
  const MORE_NOISE = [1.19, 0.53, 0.42, 0.38, 0.52, 0.58, 0.52, 0.39];
  const expectEven = (list: number[]) => list.forEach((gap) => expect(Math.abs(gap - 1)).toBeLessThan(0.06));
  /** The places of the downbeats among the beats. */
  const bars = ({ beats, downbeats }: Beats) => downbeats.map((time) => beats.indexOf(time));

  it("goes on with the pulse until the steady beats come back", () => {
    const song = heard(...steady(20), ...NOISE, ...steady(20));
    const even = evenBeats(song);
    expectEven(gaps(even));
    expect(even.beats).toHaveLength(1 + 20 + 12 + 20);
    // The steady beats themselves stay where they were heard.
    expect(even.beats.slice(0, 21)).toEqual(song.beats.slice(0, 21));
    expect(even.beats.slice(-21)).toEqual(song.beats.slice(-21));
  });

  it("spreads the difference if they come back between two beats of the pulse", () => {
    expectEven(gaps(evenBeats(heard(...steady(20), ...NOISE, 0.3, ...steady(20)))));
  });

  it("isn't misled by a few regular gaps beside the pulse, and goes on to the last beat", () => {
    const song = heard(...steady(20), ...NOISE, ...steady(11), ...MORE_NOISE, ...steady(7), 0.24, 0.72, 0.31, 0.8, 1);
    const even = evenBeats(song);
    expectEven(gaps(even));
    const left = (song.beats.at(-1)! - even.beats.at(-1)!) / 0.6;
    expect(left).toBeGreaterThan(-0.3);
    expect(left).toBeLessThan(1);
  });

  it("goes on at the pace of the beats just before, not of the whole song", () => {
    const even = evenBeats(heard(...steady(60), ...steady(40, 1.05), ...NOISE));
    for (const gap of gaps(even).slice(-8)) expect(gap).toBeCloseTo(1.05, 1);
    expect(gaps(even).at(-1)).toBe(1.05);
  });

  it("counts the bars on, whatever was heard there, until the steady beats are back", () => {
    const song = heard(...steady(20), ...NOISE, ...steady(20));
    const back = 20 + NOISE.length;
    song.downbeats = [0, 4, 8, 12, 16, 20, 21, 24, 30, 31, back + 2, back + 6, back + 10, back + 14, back + 18].map((i) => song.beats[i]!);
    expect(bars(evenBeats(song))).toEqual([0, 4, 8, 12, 16, 20, 24, 28, 32, 34, 38, 42, 46, 50]);
  });

  it("counts the bars on to the end", () => {
    const song = heard(...steady(20), ...NOISE);
    song.downbeats = [0, 4, 8, 12, 16, 20, 22, 23, 27].map((i) => song.beats[i]!);
    expect(bars(evenBeats(song))).toEqual([0, 4, 8, 12, 16, 20, 24, 28, 32]);
  });

  it("halves bars that got twice as long because every other beat was missing", () => {
    const song = heard(...steady(20), ...steady(8, 2), ...steady(20));
    song.downbeats = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48].map((i) => song.beats[i]!);
    expect(bars(evenBeats(song))).toEqual(Array.from({ length: 15 }, (_, i) => i * 4));
  });

  it("leaves an ending that slows down", () => {
    const song = heard(...steady(20), 1.1, 1.25, 1.4, 1.6, 1.9);
    expect(evenBeats(song)).toEqual(song);
  });

  it("leaves a song that is never steady for long", () => {
    const song = heard(...steady(6), ...MORE_NOISE, ...steady(5), ...NOISE);
    expect(evenBeats(song)).toEqual(song);
  });
});

describe("fetchBeats", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("evens out the beats, so the clicks, bars and loops all use the same ones", async () => {
    const song = heard(...steady(8), 0.5, 0.5, ...steady(8));
    vi.stubGlobal("fetch", async () => Response.json(song));
    expect((await fetchBeats("id", new AbortController().signal))?.beats).toHaveLength(18);
  });
});
