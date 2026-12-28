/** Scrolling this far, in pixels, makes one step. One notch of a mouse wheel is more than this. */
const DISTANCE = 50;
/** At most one step in this many ms, so a trackpad fling doesn't race. */
const PAUSE = 40;
const LINE = 33;

/** Turns wheel events into single steps: 1 for up, -1 for down, 0 while small movements still add up. */
export function wheelStepper(): (e: Pick<WheelEvent, "deltaY" | "deltaMode" | "timeStamp">) => -1 | 0 | 1 {
  let moved = 0;
  let steppedAt = -Infinity;
  return ({ deltaY, deltaMode, timeStamp }) => {
    if (deltaY * moved < 0) moved = 0;
    moved += deltaMode === 0 ? deltaY : deltaY * LINE;
    if (Math.abs(moved) < DISTANCE || timeStamp - steppedAt < PAUSE) return 0;
    const step = moved < 0 ? 1 : -1;
    moved = 0;
    steppedAt = timeStamp;
    return step;
  };
}
