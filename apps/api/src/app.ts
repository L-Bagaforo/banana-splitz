import { promises as fs } from "node:fs";
import { Hono } from "hono";
import { BeatsSchema, JobPatchSchema, STEM_LABELS, TIME_SIGNATURES } from "@banana/shared";
import { fileResponse } from "./files.ts";
import { JobRequestError, type JobService } from "./jobs.ts";
import { isJobId, isStemName, type JobPaths } from "./paths.ts";
import { UploadError } from "./upload.ts";

const STEM_FILE_RE = /^([a-z]+)\.(mp3|wav)$/;

export function createApp(jobs: JobService, paths: JobPaths): Hono {
  const app = new Hono();

  app.get("/health", (c) => c.json({ ok: true }));

  app.get("/jobs", (c) => c.json(jobs.list()));

  app.post("/jobs", async (c) => {
    try {
      const job = await jobs.createFromUpload(c.req.raw);
      return c.json(job, 201);
    } catch (err) {
      if (err instanceof UploadError) return c.json({ error: err.message }, err.status);
      throw err;
    }
  });

  app.get("/jobs/:id", (c) => {
    const job = lookup(c.req.param("id"));
    return job ? c.json(job) : c.json({ error: "Job not found." }, 404);
  });

  app.patch("/jobs/:id", async (c) => {
    try {
      const id = c.req.param("id");
      if (!isJobId(id)) throw new JobRequestError("Job not found.", 404);
      const body = JobPatchSchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new JobRequestError(`Unknown time signature. Pick one of ${TIME_SIGNATURES.join(", ")}.`, 400);
      return c.json(await jobs.setTimeSignature(id, body.data.timeSignature));
    } catch (err) {
      if (err instanceof JobRequestError) return c.json({ error: err.message }, err.status);
      throw err;
    }
  });

  app.delete("/jobs/:id", async (c) => {
    try {
      const id = c.req.param("id");
      if (!isJobId(id)) throw new JobRequestError("Job not found.", 404);
      await jobs.delete(id);
      return c.body(null, 204);
    } catch (err) {
      if (err instanceof JobRequestError) return c.json({ error: err.message }, err.status);
      throw err;
    }
  });

  // Only files of a known job and a known stem are ever served.
  app.get("/jobs/:id/stems/:file", async (c) => {
    const job = lookup(c.req.param("id"));
    const m = STEM_FILE_RE.exec(c.req.param("file"));
    const stem = m?.[1];
    const kind = m?.[2];
    if (!job || !stem || !kind || !isStemName(stem) || job.status !== "done" || !job.stems.includes(stem)) {
      return c.json({ error: "Stem not found." }, 404);
    }
    if (kind === "mp3") {
      return fileResponse(c.req.raw, paths.previewMp3(job.id, stem), "audio/mpeg");
    }
    const base = job.originalName.replace(/\.[^.]+$/, "");
    return fileResponse(c.req.raw, paths.stemWav(job.id, stem), "audio/wav", `${base} - ${STEM_LABELS[stem]}.wav`);
  });

  app.get("/jobs/:id/beats", async (c) => {
    const job = lookup(c.req.param("id"));
    const text = job?.status === "done" ? await fs.readFile(paths.beatsJson(job.id), "utf8").catch(() => null) : null;
    return text === null ? c.json({ error: "Beats not found." }, 404) : c.json(BeatsSchema.parse(JSON.parse(text)));
  });

  app.notFound((c) => c.json({ error: "Not found." }, 404));

  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "Something went wrong on the server. Check the API console." }, 500);
  });

  function lookup(id: string) {
    return isJobId(id) ? jobs.get(id) : undefined;
  }

  return app;
}
