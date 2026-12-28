import { promises as fs } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FileJobStore } from "../src/jobStore.ts";
import { JobPaths } from "../src/paths.ts";
import { jobFixture, makeTempDir, quietLog } from "./helpers.ts";

async function freshStore(dataDir?: string) {
  const dir = dataDir ?? (await makeTempDir());
  const paths = new JobPaths(dir);
  const store = new FileJobStore(paths, quietLog);
  await store.init();
  return { dir, paths, store };
}

describe("FileJobStore", () => {
  it("creates, updates and reads jobs from job.json", async () => {
    const { paths, store } = await freshStore();
    const job = jobFixture();
    await store.create(job);
    const updated = await store.update(job.id, { status: "running", stage: "separating", progress: 0.5 });

    expect(updated.status).toBe("running");
    expect(updated.createdAt).toBe(job.createdAt);
    const onDisk = JSON.parse(await fs.readFile(paths.jobJson(job.id), "utf8"));
    expect(onDisk).toMatchObject({ id: job.id, status: "running", progress: 0.5 });
  });

  it("loads a job saved before time signatures existed", async () => {
    const { dir, paths, store } = await freshStore();
    const job = jobFixture({ status: "done" });
    await store.create(job);
    const old: Record<string, unknown> = { ...job };
    delete old.timeSignature;
    await fs.writeFile(paths.jobJson(job.id), JSON.stringify(old));

    const { store: reopened } = await freshStore(dir);
    expect(reopened.get(job.id)?.timeSignature).toBeNull();
  });

  it("keeps jobs across a restart (new store instance)", async () => {
    const { dir, store } = await freshStore();
    const a = jobFixture({ createdAt: "2026-01-01T00:00:00.000Z", status: "done", stems: ["vocals"] });
    const b = jobFixture({ createdAt: "2026-02-01T00:00:00.000Z" });
    await store.create(a);
    await store.create(b);

    const { store: reopened } = await freshStore(dir);
    expect(reopened.list().map((j) => j.id)).toEqual([b.id, a.id]); // newest first
    expect(reopened.get(a.id)?.status).toBe("done");
  });

  it("skips folders without a valid job.json", async () => {
    const { dir, paths, store } = await freshStore();
    const good = jobFixture();
    await store.create(good);
    const half = crypto.randomUUID();
    await fs.mkdir(paths.dir(half)); // upload that never finished
    const broken = crypto.randomUUID();
    await fs.mkdir(paths.dir(broken));
    await fs.writeFile(paths.jobJson(broken), "{not json");
    await fs.mkdir(path.join(paths.jobsRoot, "not-a-uuid"));

    const { store: reopened } = await freshStore(dir);
    expect(reopened.list().map((j) => j.id)).toEqual([good.id]);
  });

  it("serializes many quick updates and ends with the last one on disk", async () => {
    const { paths, store } = await freshStore();
    const job = jobFixture({ status: "running" });
    await store.create(job);
    await Promise.all(Array.from({ length: 50 }, (_, i) => store.update(job.id, { progress: (i + 1) / 50 })));
    const onDisk = JSON.parse(await fs.readFile(paths.jobJson(job.id), "utf8"));
    expect(onDisk.progress).toBe(1);
  });

  it("waits for pending writes before deleting, so none of them brings the folder back", async () => {
    const { dir, paths, store } = await freshStore();
    const job = jobFixture({ status: "done" });
    await store.create(job);
    const writes = Array.from({ length: 10 }, (_, i) => store.update(job.id, { progress: i / 10 }));
    await store.delete(job.id);
    await Promise.all(writes);

    expect(store.get(job.id)).toBeUndefined();
    expect(await fs.readdir(paths.jobsRoot)).toEqual([]);
    const { store: reopened } = await freshStore(dir);
    expect(reopened.list()).toEqual([]);
  });

  it("refuses paths for ids that aren't server UUIDs", () => {
    const paths = new JobPaths("data");
    expect(() => paths.dir("../etc")).toThrow();
    expect(() => paths.dir("..\\windows")).toThrow();
  });
});
