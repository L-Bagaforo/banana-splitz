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

describe("evenBeats keeps the beats that were heard right", () => {
  const NOISE = [0.64, 0.3, 0.76, 0.72, 0.26, 0.33, 0.57, 0.48, 0.59, 0.39, 0.31, 0.43, 0.38, 0.52, 0.41, 0.73, 0.3, 0.33, 0.38, 0.46, 0.35, 0.24, 0.28, 0.5, 0.5];
  const repeat = (times: number, ...list: number[]) => Array.from({ length: times }, () => list).flat();
  /** The beats of the song from one place up to another, which must all still be there, with nothing between them. */
  const expectKept = (song: Beats, first: number, last: number) => {
    const heardThere = song.beats.slice(first, last + 1);
    expect(evenBeats(song).beats.filter((time) => time >= heardThere[0]! && time <= heardThere.at(-1)!)).toEqual(heardThere);
  };

  it("in steady parts too short to trust alone, but on one pulse, after vocals only", () => {
    const song = heard(...steady(40), ...NOISE, ...repeat(8, ...steady(12, 1.03), 0.515, 0.515), ...steady(12, 1.03));
    const even = new Set(evenBeats(song).beats);
    const real = song.beats.slice(65).filter((_, i) => i % 14 !== 13);
    expect(real.filter((time) => !even.has(time))).toEqual([]);
    expect(evenBeats(song).beats.filter((time) => time >= real[0]!)).toHaveLength(real.length);
  });

  it.each([0.88, 1.12, 1.25])("in a part at %d times the usual gap, right before vocals only", (pace) => {
    const song = heard(...steady(60), ...steady(20, pace), ...NOISE);
    expectKept(song, 60, 80);
    // The clicks go on at the pace of that part.
    expect(gaps(evenBeats(song)).at(-1)).toBeCloseTo(pace, 2);
  });

  it.each([0, 20])("in a part with a faster tempo after vocals only, with %d usual beats after it", (after) => {
    const song = heard(...steady(60), ...NOISE, ...NOISE, ...steady(60, 0.75), ...steady(after));
    expectKept(song, 110, 170 + after);
  });

  it.each([
    ["one", [2 / 3, 1 / 3]],
    ["two", [1 / 3, 1 / 3, 1 / 3]],
  ])("in a long shuffle with %s more hits in each beat", (_, hits) => {
    const shuffle = [...steady(12, 1.04), ...steady(12, 0.96)].flatMap((beat) => hits.map((hit) => hit * beat));
    const song = heard(...steady(40), ...shuffle, ...steady(40));
    expect(evenBeats(song).beats).toEqual(song.beats.filter((_, i) => i <= 40 || i >= 40 + shuffle.length || (i - 40) % hits.length === 0));
  });

  it("and takes the hit nearest to the pulse, not the first one near it", () => {
    for (const rest of [[], [0.5, 0.5], [2]]) {
      const song = heard(...steady(20), 0.85, 0.15, ...rest, ...steady(20));
      expect(evenBeats(song).beats).toContain(song.beats[22]);
      expect(evenBeats(song).beats).not.toContain(song.beats[21]);
    }
  });

  it("and fills vocals only at the pace around them, not at that of the whole song", () => {
    const vocals = repeat(4, ...NOISE).map((gap) => gap * 1.06);
    const song = heard(...steady(200), ...steady(40, 1.06), ...vocals, ...steady(40, 1.06));
    const filled = gaps(evenBeats(song)).slice(240, -40);
    for (const gap of filled) expect(Math.abs(gap / 1.06 - 1)).toBeLessThan(0.015);
  });

  it("and counts the bars as in the rest of the song, however many were heard in the vocals", () => {
    for (const every of [1, 2]) {
      const song = heard(...steady(120), ...repeat(6, ...NOISE));
      song.downbeats = song.beats.filter((_, i) => (i <= 120 ? i % 4 === 0 : i % every === 0));
      const { beats, downbeats } = evenBeats(song);
      expect(downbeats).toEqual(beats.filter((_, i) => i % 4 === 0));
    }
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
