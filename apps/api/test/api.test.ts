import { promises as fs } from "node:fs";
import path from "node:path";
import { JobSchema, STEMS } from "@banana/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { INTERRUPTED_MESSAGE } from "../src/jobs.ts";
import {
  FakeSeparator,
  jobFixture,
  lockFile,
  makeContext,
  makeTempDir,
  makeWav,
  upload,
  uploadFile,
  waitForStatus,
  type TestContext,
} from "./helpers.ts";

let fixtures: string;
let shortWav: string;
let longWav: string;

beforeAll(async () => {
  fixtures = await makeTempDir("banana-fixtures-");
  shortWav = await makeWav(path.join(fixtures, "short.wav"), 1);
  longWav = await makeWav(path.join(fixtures, "long.wav"), 4);
});

describe("POST /jobs and processing", () => {
  it("takes a song from upload to six playable, downloadable stems", async () => {
    const ctx = await makeContext();
    const res = await uploadFile(ctx.app, shortWav, "My Song.wav");
    expect(res.status).toBe(201);
    const created = JobSchema.parse(await res.json());
    expect(created).toMatchObject({ status: "queued", originalName: "My Song.wav" });
    expect(created.durationSec).toBeCloseTo(1, 1);

    // Uploaded name is display text only: the folder holds server-chosen names.
    const files = (await fs.readdir(ctx.paths.dir(created.id))).sort();
    expect(files).toEqual(expect.arrayContaining(["input.wav", "job.json", "original.wav"]));

    const done = await waitForStatus(ctx, created.id, ["done", "failed"]);
    expect(done.error).toBeNull();
    expect(done).toMatchObject({ status: "done", stems: [...STEMS], model: "fake-model", progress: 1 });

    const listed = await (await ctx.app.request("/jobs")).json();
    expect(listed[0].id).toBe(created.id);

    for (const stem of STEMS) {
      const mp3 = await ctx.app.request(`/jobs/${created.id}/stems/${stem}.mp3`);
      expect(mp3.status).toBe(200);
      expect(mp3.headers.get("content-type")).toBe("audio/mpeg");
      expect((await mp3.arrayBuffer()).byteLength).toBeGreaterThan(1000);

      const wav = await ctx.app.request(`/jobs/${created.id}/stems/${stem}.wav`);
      expect(wav.status).toBe(200);
      expect(wav.headers.get("content-type")).toBe("audio/wav");
      expect(wav.headers.get("content-disposition")).toContain("attachment");
      expect(Buffer.from(await wav.arrayBuffer()).subarray(0, 4).toString()).toBe("RIFF");
    }

    const keys = await ctx.app.request(`/jobs/${created.id}/stems/keys.wav`);
    expect(keys.headers.get("content-disposition")).toContain('filename="My Song - Keys.wav"');
  });

  it("supports byte ranges so the player can seek", async () => {
    const ctx = await makeContext();
    const { id } = await (await uploadFile(ctx.app, shortWav)).json();
    await waitForStatus(ctx, id, ["done"]);
    const res = await ctx.app.request(`/jobs/${id}/stems/vocals.mp3`, { headers: { Range: "bytes=0-99" } });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toMatch(/^bytes 0-99\/\d+$/);
    expect((await res.arrayBuffer()).byteLength).toBe(100);
  });

  it("runs two songs added together one after the other", async () => {
    const separator = new FakeSeparator({ delayMs: 200 });
    const ctx = await makeContext({ separator });
    const [a, b] = await Promise.all([uploadFile(ctx.app, shortWav, "a.wav"), uploadFile(ctx.app, shortWav, "b.wav")]);
    const jobA = await a.json();
    const jobB = await b.json();
    await waitForStatus(ctx, jobA.id, ["done"]);
    await waitForStatus(ctx, jobB.id, ["done"]);
    expect(separator.calls).toHaveLength(2);
    expect(separator.maxActive).toBe(1);
  });

  it("shows progress while running", async () => {
    const ctx = await makeContext({ separator: new FakeSeparator({ delayMs: 400 }) });
    const { id } = await (await uploadFile(ctx.app, shortWav)).json();
    const running = await waitForStatus(ctx, id, ["running"]);
    expect(running.stage).not.toBeNull();
    await waitForStatus(ctx, id, ["done"]);
  });

  it("records a worker failure with its message", async () => {
    const ctx = await makeContext({ separator: new FakeSeparator({ failWith: "CUDA is not available to PyTorch." }) });
    const { id } = await (await uploadFile(ctx.app, shortWav)).json();
    const failed = await waitForStatus(ctx, id, ["failed"]);
    expect(failed.error).toBe("CUDA is not available to PyTorch.");
    expect((await ctx.app.request(`/jobs/${id}/stems/vocals.mp3`)).status).toBe(404);
  });

  it("fails the job when the worker leaves out a stem", async () => {
    const ctx = await makeContext({ separator: new FakeSeparator({ onlyStems: ["vocals", "drums"] }) });
    const { id } = await (await uploadFile(ctx.app, shortWav)).json();
    const failed = await waitForStatus(ctx, id, ["failed"]);
    expect(failed.error).toContain("bass");
  });
});

describe("upload errors", () => {
  async function expectRejected(res: Response, status: number, text: RegExp, ctx: Awaited<ReturnType<typeof makeContext>>) {
    expect(res.status).toBe(status);
    const body = await res.json();
    expect(body.error).toMatch(text);
    // Nothing is left behind and no job is listed.
    expect(ctx.jobs.list()).toHaveLength(0);
    expect(await fs.readdir(ctx.paths.jobsRoot)).toHaveLength(0);
  }

  it("rejects a file that isn't audio", async () => {
    const ctx = await makeContext();
    const res = await upload(ctx.app, new TextEncoder().encode("definitely not audio ".repeat(100)), "notes.mp3");
    await expectRejected(res, 400, /isn't audio/, ctx);
  });

  it("rejects a file over the size limit", async () => {
    const ctx = await makeContext({ limits: { maxUploadBytes: 64 * 1024 } });
    const res = await upload(ctx.app, new Uint8Array(200 * 1024), "big.wav");
    await expectRejected(res, 413, /larger than/, ctx);
  });

  it("rejects a song that is too long", async () => {
    const ctx = await makeContext({ limits: { maxDurationSec: 2 } });
    const res = await uploadFile(ctx.app, longWav, "long.wav");
    await expectRejected(res, 400, /0:04 long\. The limit is 0:02/, ctx);
  });

  it("rejects unsupported file types", async () => {
    const ctx = await makeContext();
    const res = await uploadFile(ctx.app, shortWav, "song.exe");
    await expectRejected(res, 415, /Unsupported file type/, ctx);
  });

  it("rejects a request without a file", async () => {
    const ctx = await makeContext();
    const res = await ctx.app.request("/jobs", { method: "POST", body: new FormData() });
    expect(res.status).toBe(400);
  });

  it("never uses the uploaded filename in a path", async () => {
    const ctx = await makeContext();
    const res = await uploadFile(ctx.app, shortWav, "..\\..\\evil/../../x.wav");
    expect(res.status).toBe(201);
    const job = await res.json();
    expect(job.originalName).toBe("x.wav");
    expect(await fs.readdir(ctx.paths.jobsRoot)).toEqual([job.id]);
    await waitForStatus(ctx, job.id, ["done"]);
  });
});

describe("serving rules", () => {
  it("only serves known stems of known, finished jobs", async () => {
    const ctx = await makeContext();
    const { id } = await (await uploadFile(ctx.app, shortWav)).json();
    await waitForStatus(ctx, id, ["done"]);

    const cases = [
      `/jobs/${crypto.randomUUID()}/stems/vocals.mp3`, // unknown job
      `/jobs/${id}/stems/piano.mp3`, // unknown stem
      `/jobs/${id}/stems/vocals.flac`, // unknown kind
      `/jobs/${id}/stems/job.json`,
      `/jobs/${id}/stems/..%2Fjob.json`,
      `/jobs/..%2F..%2Fpackage.json/stems/vocals.mp3`,
      `/jobs/not-a-uuid`,
    ];
    for (const url of cases) {
      expect((await ctx.app.request(url)).status, url).toBe(404);
    }
  });
});

describe("GET /jobs/:id/beats", () => {
  const beats = { bpm: 120, beats: [0.5, 1, 1.51], downbeats: [0.5] };

  it("serves the beats of a finished song", async () => {
    const ctx = await makeContext({ separator: new FakeSeparator({ beats }) });
    const { id } = await (await uploadFile(ctx.app, shortWav)).json();
    await waitForStatus(ctx, id, ["done"]);
    const res = await ctx.app.request(`/jobs/${id}/beats`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(beats);
  });

  it("finishes a song without a clear beat, and answers 404 for its beats", async () => {
    const ctx = await makeContext();
    const { id } = await (await uploadFile(ctx.app, shortWav)).json();
    const job = await waitForStatus(ctx, id, ["done", "failed"]);
    expect(job).toMatchObject({ status: "done", error: null, stems: [...STEMS] });
    const res = await ctx.app.request(`/jobs/${id}/beats`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Beats not found." });
  });

  it("answers 404 for unknown and invalid ids", async () => {
    const ctx = await makeContext();
    for (const id of [crypto.randomUUID(), "not-a-uuid", "..%2F..%2Fpackage.json"]) {
      expect((await ctx.app.request(`/jobs/${id}/beats`)).status, id).toBe(404);
    }
  });
});

describe("PATCH /jobs/:id", () => {
  const patch = (ctx: TestContext, id: string, body: unknown) =>
    ctx.app.request(`/jobs/${id}`, { method: "PATCH", body: typeof body === "string" ? body : JSON.stringify(body) });

  it("saves a time signature, also across a restart, and removes it again", async () => {
    const ctx = await makeContext();
    const job = jobFixture({ status: "done" });
    await ctx.store.create(job);
    const res = await patch(ctx, job.id, { timeSignature: "6/8" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: job.id, timeSignature: "6/8" });
    const restarted = await makeContext({ dataDir: ctx.dataDir });
    expect(restarted.jobs.get(job.id)?.timeSignature).toBe("6/8");
    expect(await (await patch(restarted, job.id, { timeSignature: null })).json()).toMatchObject({ timeSignature: null });
  });

  it.each([{ timeSignature: "4/6" }, { timeSignature: 4 }, {}, "not json"])("refuses %j", async (body) => {
    const ctx = await makeContext();
    const job = jobFixture({ status: "done", timeSignature: "3/4" });
    await ctx.store.create(job);
    const res = await patch(ctx, job.id, body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unknown time signature. Pick one of 2/4, 3/4, 4/4, 5/4, 6/8, 7/8, 12/8." });
    expect(ctx.jobs.get(job.id)).toEqual(job);
  });

  it.each(["queued", "running", "failed"] as const)("refuses a %s song", async (status) => {
    const ctx = await makeContext();
    const job = jobFixture({ status });
    await ctx.store.create(job);
    const res = await patch(ctx, job.id, { timeSignature: "3/4" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Only a finished song can have a time signature." });
  });

  it("answers 404 for unknown and invalid ids", async () => {
    const ctx = await makeContext();
    for (const id of [crypto.randomUUID(), "not-a-uuid"]) {
      const res = await patch(ctx, id, { timeSignature: "3/4" });
      expect(res.status, id).toBe(404);
      expect(await res.json()).toEqual({ error: "Job not found." });
    }
  });

  it("keeps the old value when job.json can't be written", async () => {
    const ctx = await makeContext();
    const job = jobFixture({ status: "done", timeSignature: "3/4" });
    await ctx.store.create(job);
    await fs.mkdir(`${ctx.paths.jobJson(job.id)}.tmp`); // Takes the place of the store's temp file.
    const res = await patch(ctx, job.id, { timeSignature: "6/8" });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Couldn't save the time signature. Try again." });
    expect(ctx.jobs.get(job.id)?.timeSignature).toBe("3/4");
  });

  it("keeps the old value when several saves at once can't be written", async () => {
    const ctx = await makeContext();
    const job = jobFixture({ status: "done", timeSignature: "3/4" });
    await ctx.store.create(job);
    const blocker = `${ctx.paths.jobJson(job.id)}.tmp`;
    await fs.mkdir(blocker);
    const answers = await Promise.all((["6/8", "2/4", "5/4"] as const).map((timeSignature) => patch(ctx, job.id, { timeSignature })));
    expect(answers.map((res) => res.status)).toEqual([500, 500, 500]);
    expect(ctx.jobs.get(job.id)?.timeSignature).toBe("3/4");
    // A later save isn't held up by the failed ones.
    await fs.rmdir(blocker);
    expect((await patch(ctx, job.id, { timeSignature: "6/8" })).status).toBe(200);
    expect((await makeContext({ dataDir: ctx.dataDir })).jobs.get(job.id)?.timeSignature).toBe("6/8");
  });
});

describe("DELETE /jobs/:id", () => {
  const remove = (ctx: TestContext, id: string) => ctx.app.request(`/jobs/${id}`, { method: "DELETE" });

  it("deletes a finished song's whole folder and leaves other songs alone, also after a restart", async () => {
    const ctx = await makeContext();
    const { id } = await (await uploadFile(ctx.app, shortWav, "a.wav")).json();
    const { id: other } = await (await uploadFile(ctx.app, shortWav, "b.wav")).json();
    await waitForStatus(ctx, id, ["done"]);
    await waitForStatus(ctx, other, ["done"]);

    const res = await remove(ctx, id);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");

    expect(await fs.readdir(ctx.paths.jobsRoot)).toEqual([other]);
    expect((await ctx.app.request(`/jobs/${id}`)).status).toBe(404);
    expect((await ctx.app.request(`/jobs/${other}/stems/vocals.wav`)).status).toBe(200);
    const restarted = await makeContext({ dataDir: ctx.dataDir });
    expect(restarted.jobs.list().map((j) => j.id)).toEqual([other]);
  });

  it("deletes a failed song", async () => {
    const ctx = await makeContext({ separator: new FakeSeparator({ failWith: "Out of memory." }) });
    const { id } = await (await uploadFile(ctx.app, shortWav)).json();
    await waitForStatus(ctx, id, ["failed"]);
    expect((await remove(ctx, id)).status).toBe(204);
    expect(ctx.jobs.list()).toEqual([]);
    expect(await fs.readdir(ctx.paths.jobsRoot)).toEqual([]);
  });

  it("answers 404 for unknown, invalid and already deleted ids", async () => {
    const ctx = await makeContext();
    const gone = jobFixture({ status: "done" });
    await ctx.store.create(gone);
    await remove(ctx, gone.id);
    for (const id of [gone.id, crypto.randomUUID(), "not-a-uuid", "..%2F..%2Fpackage.json"]) {
      const res = await remove(ctx, id);
      expect(res.status, id).toBe(404);
      expect(await res.json()).toEqual({ error: "Job not found." });
    }
  });

  it.each(["queued", "running"] as const)("refuses a %s song and keeps its files", async (status) => {
    const ctx = await makeContext();
    const job = jobFixture({ status });
    await ctx.store.create(job);
    const res = await remove(ctx, job.id);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This song is still being split. Wait until it finishes, then delete it." });
    expect(ctx.jobs.get(job.id)?.status).toBe(status);
    expect(await fs.readdir(ctx.paths.dir(job.id))).toEqual(["job.json"]);
  });

  // Only Windows refuses to delete a file that another program has open.
  it.runIf(process.platform === "win32")("keeps a song whose file is in use, and finishes the delete on a retry", async () => {
    const ctx = await makeContext();
    const job = jobFixture({ status: "done", stems: ["vocals"] });
    await ctx.store.create(job);
    await fs.mkdir(ctx.paths.stemsDir(job.id));
    const wav = ctx.paths.stemWav(job.id, "vocals");
    await fs.writeFile(wav, "audio");

    const unlock = await lockFile(wav);
    try {
      const res = await remove(ctx, job.id);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Some of this song's files are in use. Close anything using them, then try again." });
      expect(ctx.jobs.get(job.id)).toEqual(job);
      // Still listed after a restart too, so the rest can always be deleted.
      const restarted = await makeContext({ dataDir: ctx.dataDir });
      expect(restarted.jobs.list().map((j) => j.id)).toEqual([job.id]);
    } finally {
      await unlock();
    }

    expect((await remove(ctx, job.id)).status).toBe(204);
    expect(await fs.readdir(ctx.paths.jobsRoot)).toEqual([]);
    expect(ctx.jobs.list()).toEqual([]);
  });
});

describe("restart", () => {
  it("keeps finished jobs and marks interrupted ones as failed", async () => {
    const dataDir = await makeTempDir();
    const first = await makeContext({ dataDir });
    const { id: doneId } = await (await uploadFile(first.app, shortWav)).json();
    await waitForStatus(first, doneId, ["done"]);
    const stuckRunning = jobFixture({ status: "running", stage: "separating", progress: 0.4 });
    const stuckQueued = jobFixture({ status: "queued" });
    await first.store.create(stuckRunning);
    await first.store.create(stuckQueued);

    // "Restart": a new store and service over the same data folder.
    const second = await makeContext({ dataDir });
    expect(await second.jobs.failInterruptedJobs()).toBe(2);

    expect(second.store.get(doneId)?.status).toBe("done");
    expect((await second.app.request(`/jobs/${doneId}/stems/drums.mp3`)).status).toBe(200);
    for (const id of [stuckRunning.id, stuckQueued.id]) {
      expect(second.store.get(id)).toMatchObject({ status: "failed", error: INTERRUPTED_MESSAGE });
    }
  });
});
