import { describe, expect, it } from "vitest";
import { beatsIn, dragLoop, keepInside, loopBetween, moveEdge, shiftLoop, snapPoints } from "../src/lib/loop";

// A beat every half second from 1 s on, in a song of 10.2 s.
const beats = Array.from({ length: 19 }, (_, i) => 1 + i / 2);
const points = snapPoints(beats, 10.2);
const between = (a: number, b: number) => loopBetween(a, b, points, 10.2);

describe("snapPoints", () => {
  it("are the beats and both ends of the song, unless a beat is about there already", () => {
    expect(points).toEqual([0, ...beats]);
    expect(snapPoints([0.1, 0.6], 2)).toEqual([0.1, 0.6, 2]);
  });

  it("leave out beats that are too close together or after the end", () => {
    expect(snapPoints([1, 1.08, 1.5, 2, 2.5], 2)).toEqual([0, 1, 1.5, 2]);
  });

  it("are missing without beats", () => {
    expect(snapPoints(undefined, 10)).toBeNull();
    expect(snapPoints([], 10)).toBeNull();
    expect(snapPoints([0], 0.2)).toBeNull();
  });
});

describe("loopBetween", () => {
  it("snaps both ends to the nearest beat, in either direction", () => {
    expect(between(2.1, 3.9)).toEqual({ start: 2, end: 4 });
    expect(between(3.9, 2.1)).toEqual({ start: 2, end: 4 });
  });

  it("takes the one beat that a tiny drag is in", () => {
    expect(between(2.05, 2.1)).toEqual({ start: 2, end: 2.5 });
    expect(between(1.9, 1.95)).toEqual({ start: 1.5, end: 2 });
  });

  it("stays inside the song", () => {
    expect(between(-5, 1.1)).toEqual({ start: 0, end: 1 });
    expect(between(9.4, 50)).toEqual({ start: 9.5, end: 10 });
    expect(between(50, 60)).toEqual({ start: 9.5, end: 10 });
    expect(between(-5, -3)).toEqual({ start: 0, end: 1 });
  });

  it("doesn't snap without beats, but is at least half a second", () => {
    const free = (a: number, b: number) => loopBetween(a, b, null, 10);
    expect(free(3.33, 1.11)).toEqual({ start: 1.11, end: 3.33 });
    expect(free(3, 3.1)).toEqual({ start: 3, end: 3.5 });
    expect(free(9.9, 12)).toEqual({ start: 9.5, end: 10 });
    expect(loopBetween(0.1, 0.2, null, 0.3)).toEqual({ start: 0, end: 0.3 });
  });
});

describe("moveEdge", () => {
  const move = (edge: "start" | "end", by: number, loop = { start: 2, end: 3 }) => moveEdge(loop, edge, by, points, 10.2);

  it("moves an end by a beat, also from a place rounded to a sample", () => {
    expect(move("start", -1)).toEqual({ start: 1.5, end: 3 });
    expect(move("end", 1, { start: 2, end: 3.00001 })).toEqual({ start: 2, end: 3.5 });
  });

  it("keeps one beat, and stays inside the song", () => {
    expect(move("start", 5)).toEqual({ start: 2.5, end: 3 });
    expect(move("end", -5)).toEqual({ start: 2, end: 2.5 });
    expect(move("start", -50)).toEqual({ start: 0, end: 3 });
    expect(move("end", 50)).toEqual({ start: 2, end: 10 });
  });

  it("moves by a tenth of a second without beats", () => {
    const free = (edge: "start" | "end", by: number) => moveEdge({ start: 2, end: 2.6 }, edge, by, null, 10);
    expect(free("end", 1).end).toBeCloseTo(2.7);
    expect(free("start", 3).start).toBeCloseTo(2.1);
    expect(free("end", -3).end).toBeCloseTo(2.5);
  });
});

describe("moving the whole loop", () => {
  const loop = { start: 2, end: 3.5 };

  it("goes by beats and keeps their number, also where they are uneven", () => {
    expect(shiftLoop(loop, 1, points, 10.2)).toEqual({ start: 2.5, end: 4 });
    expect(shiftLoop({ start: 2.00001, end: 3.50001 }, -1, points, 10.2)).toEqual({ start: 1.5, end: 3 });
    expect(shiftLoop({ start: 0, end: 1 }, 1, [0, 1, 1.4, 2], 2)).toEqual({ start: 1, end: 1.4 });
  });

  it("stops at both ends of the song without getting shorter", () => {
    expect(shiftLoop(loop, 50, points, 10.2)).toEqual({ start: 8.5, end: 10 });
    expect(shiftLoop(loop, -50, points, 10.2)).toEqual({ start: 0, end: 2 });
  });

  it("follows a drag to the nearest beat", () => {
    expect(dragLoop(loop, 0.2, points, 10.2)).toEqual(loop);
    expect(dragLoop(loop, 1.3, points, 10.2)).toEqual({ start: 3.5, end: 5 });
    expect(dragLoop(loop, -0.4, points, 10.2)).toEqual({ start: 1.5, end: 3 });
    expect(dragLoop(loop, 99, points, 10.2)).toEqual({ start: 8.5, end: 10 });
  });

  it("goes anywhere without beats, by tenths of a second with a step", () => {
    const step = shiftLoop(loop, -1, null, 10);
    expect([step.start, step.end]).toEqual([expect.closeTo(1.9), expect.closeTo(3.4)]);
    const dragged = dragLoop(loop, 1.23, null, 10);
    expect([dragged.start, dragged.end]).toEqual([expect.closeTo(3.23), expect.closeTo(4.73)]);
    expect(dragLoop(loop, 99, null, 10)).toEqual({ start: 8.5, end: 10 });
  });
});

it("keepInside goes to the start from outside", () => {
  const loop = { start: 2, end: 4 };
  expect([1, 2, 3.9, 4, Infinity].map((s) => keepInside(s, loop))).toEqual([2, 2, 3.9, 2, 2]);
});

it("beatsIn counts the first beat but not the one at the end, also when rounded", () => {
  expect(beatsIn({ start: 2, end: 4 }, beats)).toBe(4);
  expect(beatsIn({ start: 2.00001, end: 4.00001 }, beats)).toBe(4);
});
