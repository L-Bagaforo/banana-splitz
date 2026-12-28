import { describe, expect, it } from "vitest";
import { wheelStepper } from "../src/lib/wheelStep";

/** Total steps for a list of deltas, `every` ms apart. */
function scroll(deltas: number[], every: number, deltaMode = 0) {
  const step = wheelStepper();
  return deltas.reduce((sum, deltaY, i) => sum + step({ deltaY, deltaMode, timeStamp: i * every }), 0);
}

describe("wheelStepper", () => {
  it("makes one step per notch, up for up", () => {
    expect(scroll([-100, -100, -100], 80)).toBe(3);
    expect(scroll([120], 80)).toBe(-1);
    expect(scroll([-3, -3], 80, 1)).toBe(2); // Firefox counts lines.
  });

  it("adds up small trackpad movements", () => {
    expect(scroll(Array(9).fill(-5), 16)).toBe(0);
    expect(scroll(Array(20).fill(-5), 16)).toBe(2);
  });

  it("doesn't race on a fling", () => {
    expect(scroll(Array(60).fill(-90), 16)).toBeLessThanOrEqual(25);
  });

  it("starts over when the direction changes", () => {
    expect(scroll([-45, 10, 30], 100)).toBe(0);
  });
});
