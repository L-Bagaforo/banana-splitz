import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { STEMS, type Beats, type Job, type WorkerEvent } from "@banana/shared";
import { createApp } from "../src/app.ts";
import { DEFAULT_LIMITS, type Limits } from "../src/config.ts";
import { JobService } from "../src/jobs.ts";
import { FileJobStore } from "../src/jobStore.ts";
import { JobPaths } from "../src/paths.ts";
import { SeparationFailed, type SeparationRequest, type SeparationResult, type Separator } from "../src/separator.ts";

const run = promisify(execFile);

export const quietLog = { info: () => {}, warn: () => {}, error: () => {} };

export async function makeTempDir(prefix = "banana-test-"): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** A short stereo sine-wave WAV made with ffmpeg. */
export async function makeWav(file: string, seconds: number, freq = 440): Promise<string> {
  await run(
    "ffmpeg",
    ["-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=${freq}:duration=${seconds}`, "-ac", "2", "-ar", "44100", file],
    { windowsHide: true },
  );
  return file;
}

/** Windows only: opens a file in another process, without sharing it, until the returned function is called. */
export async function lockFile(file: string): Promise<() => Promise<void>> {
  const script = "$f = [IO.File]::Open($env:LOCK_FILE, 'Open', 'Read', 'None'); 'locked'; [Console]::In.ReadLine() | Out-Null; $f.Close()";
  const holder = spawn("powershell.exe", ["-NoProfile", "-Command", script], {
    env: { ...process.env, LOCK_FILE: file },
    stdio: ["pipe", "pipe", "inherit"],
    windowsHide: true,
  });
  const exited = once(holder, "exit");
  await Promise.race([
    once(holder.stdout, "data"),
    exited.then(() => {
      throw new Error("Couldn't lock the file.");
    }),
  ]);
  return async () => {
    holder.stdin.end("\n");
    await exited;
  };
}

export interface FakeSeparatorOptions {
  delayMs?: number;
  /** Fail with this user-facing message instead of writing stems. */
  failWith?: string;
  /** Write only these stems (to test the missing-stem check). */
  onlyStems?: string[];
  /** Write these beats; without them, act like a song with no clear beat. */
  beats?: Beats;
}

/**
 * Stands in for the Python worker: emits the same events and writes short WAV stems
 * with ffmpeg, so no GPU is needed. Records how many separations ran at once.
 */
export class FakeSeparator implements Separator {
  active = 0;
  maxActive = 0;
  calls: string[] = [];

  constructor(private readonly opts: FakeSeparatorOptions = {}) {}

  async separate(req: SeparationRequest, onEvent: (e: WorkerEvent) => void): Promise<SeparationResult> {
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    this.calls.push(req.inputWav);
    try {
      onEvent({ type: "stage", stage: "starting" });
      onEvent({ type: "stage", stage: "separating", settings: { model: "fake-model" } });
      for (const value of [0.25, 0.5, 0.75, 1]) {
        await sleep((this.opts.delayMs ?? 0) / 4);
        onEvent({ type: "progress", value });
      }
      if (this.opts.failWith) {
        onEvent({ type: "error", message: this.opts.failWith });
        throw new SeparationFailed(this.opts.failWith);
      }
      await fs.mkdir(req.outDir, { recursive: true });
      const stems = this.opts.onlyStems ?? [...STEMS];
      await Promise.all(stems.map((s, i) => makeWav(path.join(req.outDir, `${s}.wav`), 0.5, 220 * (i + 1))));
      onEvent({ type: "stage", stage: "beats" });
      if (this.opts.beats) await fs.writeFile(req.beatsFile, JSON.stringify(this.opts.beats));
      onEvent({ type: "stage", stage: "checking" });
      return { stems: stems as SeparationResult["stems"], model: "fake-model", seconds: 0.1 };
    } finally {
      this.active--;
    }
  }
}

export interface TestContext {
  dataDir: string;
  paths: JobPaths;
  store: FileJobStore;
  jobs: JobService;
  app: ReturnType<typeof createApp>;
  separator: Separator;
}

export async function makeContext(
  opts: { separator?: Separator; limits?: Partial<Limits>; dataDir?: string } = {},
): Promise<TestContext> {
  const dataDir = opts.dataDir ?? (await makeTempDir());
  const paths = new JobPaths(dataDir);
  const store = new FileJobStore(paths, quietLog);
  await store.init();
  const separator = opts.separator ?? new FakeSeparator();
  const jobs = new JobService({ store, paths, separator, limits: { ...DEFAULT_LIMITS, ...opts.limits }, log: quietLog });
  return { dataDir, paths, store, jobs, app: createApp(jobs, paths), separator };
}

export async function upload(app: TestContext["app"], bytes: Uint8Array, filename: string): Promise<Response> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)]), filename);
  return app.request("/jobs", { method: "POST", body: form });
}

export async function uploadFile(app: TestContext["app"], file: string, filename = path.basename(file)): Promise<Response> {
  return upload(app, await fs.readFile(file), filename);
}

export async function waitForStatus(ctx: TestContext, id: string, statuses: Job["status"][], timeoutMs = 20_000): Promise<Job> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const job = ctx.store.get(id);
    if (job && statuses.includes(job.status)) return job;
    if (Date.now() > deadline) throw new Error(`Job ${id} stuck in ${job?.status}`);
    await sleep(25);
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function jobFixture(overrides: Partial<Job> = {}): Job {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    originalName: "song.mp3",
    status: "queued",
    createdAt: now,
    updatedAt: now,
    durationSec: 200,
    stage: null,
    progress: null,
    error: null,
    stems: [],
    model: null,
    processingSec: null,
    timeSignature: null,
    ...overrides,
  };
}
