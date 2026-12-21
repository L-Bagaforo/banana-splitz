import { describe, expect, it } from "vitest";
import { JobQueue } from "../src/queue.ts";
import { quietLog, sleep } from "./helpers.ts";

describe("JobQueue", () => {
  it("runs one job at a time, in order", async () => {
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;
    const queue = new JobQueue(async (id) => {
      active++;
      maxActive = Math.max(maxActive, active);
      events.push(`start ${id}`);
      await sleep(20);
      events.push(`end ${id}`);
      active--;
    }, quietLog);

    queue.enqueue("a");
    queue.enqueue("b");
    queue.enqueue("c");
    await queue.onIdle();

    expect(maxActive).toBe(1);
    expect(events).toEqual(["start a", "end a", "start b", "end b", "start c", "end c"]);
  });

  it("keeps going after a job throws", async () => {
    const done: string[] = [];
    const queue = new JobQueue(async (id) => {
      if (id === "bad") throw new Error("boom");
      done.push(id);
    }, quietLog);
    queue.enqueue("bad");
    queue.enqueue("good");
    await queue.onIdle();
    expect(done).toEqual(["good"]);
  });
});
