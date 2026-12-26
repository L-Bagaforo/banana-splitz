import type { Job } from "@banana/shared";
import { describe, expect, it } from "vitest";
import { resolveSplit, type SplitInput } from "../src/lib/split";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

function job(id: string, over: Partial<Job> = {}): Job {
  return {
    id,
    originalName: "Song.mp3",
    status: "queued",
    createdAt: "2026-12-22T10:00:00.000Z",
    updatedAt: "2026-12-22T10:00:00.000Z",
    durationSec: 159,
    stage: null,
    progress: null,
    error: null,
    stems: [],
    model: null,
    processingSec: null,
    timeSignature: null,
    ...over,
  };
}

const resolve = (over: Partial<SplitInput>) =>
  resolveSplit({ search: "", jobs: [], jobsFailed: false, upload: { kind: "idle" }, unseen: new Set(), ...over });

describe("/split?job=ID", () => {
  const search = `job=${A}`;
  it("shows the stage of that song and leaves the address alone", () => {
    const stage = (over: Partial<Job>) => resolve({ search, jobs: [job(A, over)] });
    expect(stage({ status: "queued" })).toMatchObject({ stage: { kind: "separating", job: { id: A } }, goTo: null });
    expect(stage({ status: "running" }).stage.kind).toBe("separating");
    expect(stage({ status: "done" }).stage.kind).toBe("done");
    expect(stage({ status: "failed", error: "Out of memory." }).stage).toEqual({ kind: "failed", message: "Out of memory.", jobId: A });
  });
  it("waits for the list, then reports an unknown id or an unreachable API", () => {
    expect(resolve({ search, jobs: undefined }).stage.kind).toBe("pending");
    expect(resolve({ search, jobs: undefined, jobsFailed: true }).stage.kind).toBe("offline");
    expect(resolve({ search, jobs: [job(B)] }).stage).toMatchObject({ kind: "failed", message: "That song isn't in the library." });
  });
  it("plays the loading animation only for the song just uploaded", () => {
    const upload = { kind: "finished", job: job(A) } as const;
    expect(resolve({ search, jobs: [job(A)], upload }).stage.kind).toBe("loading");
    expect(resolve({ search, jobs: undefined, upload }).stage.kind).toBe("loading");
    expect(resolve({ search, jobs: [job(A, { status: "done" })], upload }).stage.kind).toBe("done");
    expect(resolve({ search: `job=${B}`, jobs: [job(A), job(B)], upload }).stage.kind).toBe("separating");
  });
  it("keeps showing that song while another one uploads", () => {
    const upload = { kind: "checking", name: "b.mp3" } as const;
    expect(resolve({ search, jobs: [job(A)], upload }).stage.kind).toBe("separating");
  });
});

describe("/split?new", () => {
  it("is empty even while songs are separating or unseen", () => {
    const jobs = [job(A, { status: "running" }), job(B, { status: "done" })];
    expect(resolve({ search: "new", jobs, unseen: new Set([B]) })).toEqual({ stage: { kind: "drop" }, goTo: null });
    expect(resolve({ search: "new", jobs: undefined }).stage.kind).toBe("drop");
  });
  it("still shows an upload, and moves on when it finishes", () => {
    const upload = { kind: "uploading", name: "a.mp3", loaded: 1, total: 2 } as const;
    expect(resolve({ search: "new", upload }).stage).toEqual({ kind: "uploading", upload });
    expect(resolve({ search: "new", jobs: [job(A)], upload: { kind: "finished", job: job(A) } })).toMatchObject({
      stage: { kind: "loading" },
      goTo: A,
    });
  });
});

describe("/split", () => {
  const running = job(A, { status: "running" });
  it("shows the current upload or its error first", () => {
    const upload = { kind: "checking", name: "a.mp3" } as const;
    expect(resolve({ jobs: [running], upload }).stage).toEqual({ kind: "uploading", upload });
    expect(resolve({ jobs: [running], upload: { kind: "error", message: "The file is empty." } }).stage).toEqual({
      kind: "failed",
      message: "The file is empty.",
      jobId: null,
    });
  });
  it("then the song separating now, else the oldest queued one", () => {
    const later = job(B, { createdAt: "2026-12-22T10:02:00.000Z" });
    const sooner = job(C, { createdAt: "2026-12-22T10:01:00.000Z" });
    expect(resolve({ jobs: [later, sooner, running] }).goTo).toBe(A);
    expect(resolve({ jobs: [later, sooner] }).goTo).toBe(C);
  });
  it("then the latest finished or failed song not seen yet", () => {
    const early = job(A, { status: "done", updatedAt: "2026-12-22T10:05:00.000Z" });
    const late = job(B, { status: "failed", updatedAt: "2026-12-22T10:06:00.000Z" });
    expect(resolve({ jobs: [early, late], unseen: new Set([A, B]) }).goTo).toBe(B);
    expect(resolve({ jobs: [early, late], unseen: new Set([A]) })).toMatchObject({ stage: { kind: "done" }, goTo: A });
  });
  it("and otherwise the empty drop zone, also after a finished upload was seen in the library", () => {
    const done = job(A, { status: "done" });
    expect(resolve({ jobs: [done] })).toEqual({ stage: { kind: "drop" }, goTo: null });
    expect(resolve({ jobs: [done], upload: { kind: "finished", job: job(A) } }).stage.kind).toBe("drop");
    expect(resolve({ jobs: undefined }).stage.kind).toBe("pending");
    expect(resolve({ jobs: undefined, jobsFailed: true }).stage.kind).toBe("drop");
  });
});

describe("after deleting the song just uploaded", () => {
  const upload = { kind: "finished", job: job(A) } as const;
  it("shows the drop zone, even if the upload or the unseen songs still name it", () => {
    for (const search of ["", "new"]) {
      expect(resolve({ search, jobs: [], upload, unseen: new Set([A]) })).toEqual({ stage: { kind: "drop" }, goTo: null });
    }
  });
  it("doesn't play the loading animation for its old address", () => {
    expect(resolve({ search: `job=${A}`, jobs: [], upload }).stage).toMatchObject({ kind: "failed", message: "That song isn't in the library." });
  });
});
