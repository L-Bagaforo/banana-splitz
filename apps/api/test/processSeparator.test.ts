import { promises as fs } from "node:fs";
import path from "node:path";
import type { WorkerEvent } from "@banana/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { parseWorkerLine, ProcessSeparator, SeparationFailed } from "../src/separator.ts";
import { makeTempDir } from "./helpers.ts";

/**
 * Exercises the real spawn + JSON-lines parsing with a tiny Node script standing
 * in for separate.py, so no Python or GPU is needed.
 */
const FAKE_WORKER = `
const mode = process.env.FAKE_MODE;
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
console.error("loading model... (stderr)");
out({ type: "stage", stage: "separating", settings: { model: "m.ckpt" } });
process.stdout.write("some library print that is not JSON\\n");
out({ type: "progress", value: 0.5 });
if (mode === "error") { out({ type: "error", message: "GPU ran out of memory." }); process.exit(1); }
if (mode === "crash") { console.error("Traceback: boom"); process.exit(3); }
out({ type: "progress", value: 1 });
out({ type: "done", stems: { vocals: "v.wav" }, seconds: 1.5, settings: { model: "m.ckpt" } });
`;

let dir: string;
let script: string;

beforeAll(async () => {
  dir = await makeTempDir("banana-worker-");
  script = path.join(dir, "fake_worker.cjs");
  await fs.writeFile(script, FAKE_WORKER);
});

function runWith(mode: string) {
  process.env.FAKE_MODE = mode;
  const sep = new ProcessSeparator(process.execPath, [script], dir);
  const events: WorkerEvent[] = [];
  const logFile = path.join(dir, `${mode}.log`);
  const promise = sep.separate({ inputWav: "in.wav", outDir: dir, beatsFile: "beats.json", logFile }, (e) => events.push(e));
  return { promise, events, logFile };
}

describe("ProcessSeparator", () => {
  it("parses events from stdout and logs everything else", async () => {
    const { promise, events, logFile } = runWith("ok");
    const result = await promise;
    expect(result).toEqual({ stems: ["vocals"], model: "m.ckpt", seconds: 1.5 });
    expect(events.map((e) => e.type)).toEqual(["stage", "progress", "progress", "done"]);
    const log = await fs.readFile(logFile, "utf8");
    expect(log).toContain("loading model... (stderr)");
    expect(log).toContain("[stdout, not an event] some library print");
  });

  it("rejects with the worker's own error message", async () => {
    const { promise } = runWith("error");
    await expect(promise).rejects.toThrow(new SeparationFailed("GPU ran out of memory."));
  });

  it("explains a crash without an error event", async () => {
    const { promise } = runWith("crash");
    await expect(promise).rejects.toThrow(/exited with code 3.*Traceback: boom/);
  });

  it("explains when the worker can't be started", async () => {
    const sep = new ProcessSeparator(path.join(dir, "missing-python.exe"), [], dir);
    await expect(sep.separate({ inputWav: "x", outDir: dir, beatsFile: "beats.json", logFile: path.join(dir, "m.log") }, () => {})).rejects.toThrow(
      /Couldn't start the worker/,
    );
  });
});

describe("parseWorkerLine", () => {
  it("accepts valid events and ignores anything else", () => {
    expect(parseWorkerLine('{"type":"progress","value":0.3}')).toEqual({ type: "progress", value: 0.3 });
    expect(parseWorkerLine('{"type":"progress","value":7}')).toBeNull();
    expect(parseWorkerLine('{"type":"unknown"}')).toBeNull();
    expect(parseWorkerLine("not json")).toBeNull();
    expect(parseWorkerLine("{broken")).toBeNull();
  });
});
