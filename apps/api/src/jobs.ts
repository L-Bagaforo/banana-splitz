import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { STEMS, type Job, type StemName, type TimeSignature, type WorkerEvent } from "@banana/shared";
import type { Limits } from "./config.ts";
import type { JobStore } from "./jobStore.ts";
import { convertToWav, MediaError, makeMp3Preview, probeAudio } from "./media.ts";
import type { JobPaths } from "./paths.ts";
import { JobQueue } from "./queue.ts";
import { SeparationFailed, type Separator } from "./separator.ts";
import { receiveSingleFile, UploadError } from "./upload.ts";

export const INTERRUPTED_MESSAGE = "Interrupted because the API restarted. Upload the song again to retry.";

/** A request about an existing job that was refused or didn't finish. The message is shown on the page. */
export class JobRequestError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 500,
  ) {
    super(message);
  }
}

export interface JobServiceDeps {
  store: JobStore;
  paths: JobPaths;
  separator: Separator;
  limits: Limits;
  log?: Pick<Console, "info" | "warn" | "error">;
}

export class JobService {
  readonly queue: JobQueue;
  private readonly store: JobStore;
  private readonly paths: JobPaths;
  private readonly separator: Separator;
  private readonly limits: Limits;
  private readonly log: Pick<Console, "info" | "warn" | "error">;
  /** The last save of a time signature under way, by job. */
  private readonly saves = new Map<string, Promise<void>>();

  constructor(deps: JobServiceDeps) {
    this.store = deps.store;
    this.paths = deps.paths;
    this.separator = deps.separator;
    this.limits = deps.limits;
    this.log = deps.log ?? console;
    this.queue = new JobQueue((id) => this.process(id), this.log);
  }

  list(): Job[] {
    return this.store.list();
  }

  get(id: string): Job | undefined {
    return this.store.get(id);
  }

  /** Mark jobs left queued/running by a previous run of the API as failed. */
  async failInterruptedJobs(): Promise<number> {
    let count = 0;
    for (const job of this.store.list()) {
      if (job.status === "queued" || job.status === "running") {
        await this.store.update(job.id, { status: "failed", stage: null, error: INTERRUPTED_MESSAGE });
        count++;
      }
    }
    return count;
  }

  /**
   * Stream an upload into a fresh job folder, check it, convert it, and queue it.
   * Throws UploadError (with an HTTP status) for anything the user should fix.
   */
  async createFromUpload(req: Request): Promise<Job> {
    const id = randomUUID();
    const dir = this.paths.dir(id);
    await fs.mkdir(dir, { recursive: true });
    try {
      const received = await receiveSingleFile(req, this.limits.maxUploadBytes, (ext) => this.paths.original(id, ext));
      const original = this.paths.original(id, received.ext);

      const { durationSec } = await probeOrReject(original);
      if (durationSec > this.limits.maxDurationSec) {
        throw new UploadError(
          `The song is ${formatDuration(durationSec)} long. The limit is ${formatDuration(this.limits.maxDurationSec)}.`,
          400,
        );
      }
      try {
        await convertToWav(original, this.paths.inputWav(id));
      } catch (err) {
        throw new UploadError(err instanceof Error ? err.message : String(err), 400);
      }

      const now = new Date().toISOString();
      const job: Job = {
        id,
        originalName: received.originalName,
        status: "queued",
        createdAt: now,
        updatedAt: now,
        durationSec: Math.round(durationSec * 10) / 10,
        stage: null,
        progress: null,
        error: null,
        stems: [],
        model: null,
        processingSec: null,
        timeSignature: null,
      };
      await this.store.create(job);
      this.queue.enqueue(id);
      this.log.info(`Job ${id} queued (${received.originalName}, ${formatDuration(durationSec)})`);
      return job;
    } catch (err) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
      throw err;
    }
  }

  /** Delete a finished or failed job and its whole folder. Throws JobRequestError if that isn't possible. */
  async delete(id: string): Promise<void> {
    const job = this.store.get(id);
    if (!job) throw new JobRequestError("Job not found.", 404);
    if (job.status === "queued" || job.status === "running") {
      throw new JobRequestError("This song is still being split. Wait until it finishes, then delete it.", 409);
    }
    try {
      await this.store.delete(id);
    } catch (err) {
      this.log.error(`Couldn't delete job ${id}:`, err);
      throw new JobRequestError("Some of this song's files are in use. Close anything using them, then try again.", 500);
    }
    this.log.info(`Job ${id} deleted (${job.originalName})`);
  }

  /** Save the user's time signature for a finished job, or null to go by the detected beats. Throws JobRequestError if that isn't possible. */
  setTimeSignature(id: string, value: TimeSignature | null): Promise<Job> {
    // One after another for each job, so a save that fails can't undo another one, or go back to a value that was never saved.
    const previous = this.saves.get(id) ?? Promise.resolve();
    const save = previous.then(() => this.saveTimeSignature(id, value));
    const settled = save.then(
      () => undefined,
      () => undefined,
    );
    this.saves.set(id, settled);
    void settled.then(() => {
      if (this.saves.get(id) === settled) this.saves.delete(id);
    });
    return save;
  }

  private async saveTimeSignature(id: string, value: TimeSignature | null): Promise<Job> {
    const job = this.store.get(id);
    if (!job) throw new JobRequestError("Job not found.", 404);
    if (job.status !== "done") throw new JobRequestError("Only a finished song can have a time signature.", 409);
    try {
      return await this.store.update(id, { timeSignature: value });
    } catch (err) {
      this.log.error(`Couldn't save the time signature of job ${id}:`, err);
      // The store changes its memory before it writes, so without this the unsaved value would still be listed.
      await this.store.update(id, { timeSignature: job.timeSignature }).catch(() => undefined);
      throw new JobRequestError("Couldn't save the time signature. Try again.", 500);
    }
  }

  /** Run one job end to end. Never throws: failures are recorded on the job. */
  private async process(id: string): Promise<void> {
    const started = Date.now();
    try {
      await this.store.update(id, { status: "running", stage: "starting", progress: null, error: null });
      await fs.mkdir(this.paths.stemsDir(id), { recursive: true });

      const progress = new ProgressWriter((patch) => this.store.update(id, patch));
      const result = await this.separator.separate(
        {
          inputWav: this.paths.inputWav(id),
          outDir: this.paths.stemsDir(id),
          beatsFile: this.paths.beatsJson(id),
          logFile: this.paths.workerLog(id),
        },
        (event) => progress.onEvent(event),
      );
      await progress.flush();

      const missing: StemName[] = [];
      for (const stem of STEMS) {
        if (!(await exists(this.paths.stemWav(id, stem)))) missing.push(stem);
      }
      if (missing.length) throw new SeparationFailed(`The worker didn't produce: ${missing.join(", ")}.`);

      await this.store.update(id, { stage: "previews", progress: null });
      await fs.mkdir(this.paths.previewsDir(id), { recursive: true });
      for (const stem of STEMS) {
        await makeMp3Preview(this.paths.stemWav(id, stem), this.paths.previewMp3(id, stem));
      }

      await this.store.update(id, {
        status: "done",
        stage: null,
        progress: 1,
        stems: [...STEMS],
        model: result.model,
        processingSec: Math.round((Date.now() - started) / 100) / 10,
      });
      this.log.info(`Job ${id} done in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    } catch (err) {
      const message =
        err instanceof SeparationFailed || err instanceof MediaError
          ? err.message
          : `Unexpected error: ${err instanceof Error ? err.message : String(err)}`;
      this.log.error(`Job ${id} failed: ${message}`);
      await this.store.update(id, { status: "failed", stage: null, error: message }).catch((e) => {
        this.log.error(`Couldn't record failure for job ${id}:`, e);
      });
    }
  }
}

const STAGES_WITH_PROGRESS = new Set(["separating", "retrying", "guitar"]);

/** Turns worker events into job updates, without awaiting inside the event handler. */
class ProgressWriter {
  private chain: Promise<unknown> = Promise.resolve();
  private lastWritten = -1;

  constructor(private readonly write: (patch: { stage?: string | null; progress?: number | null }) => Promise<unknown>) {}

  onEvent(event: WorkerEvent): void {
    if (event.type === "stage") {
      this.enqueue({ stage: event.stage, progress: STAGES_WITH_PROGRESS.has(event.stage) ? 0 : null });
      this.lastWritten = 0;
    } else if (event.type === "progress") {
      // Skip tiny steps; always write the final 100%.
      if (event.value - this.lastWritten >= 0.01 || event.value >= 1) {
        this.lastWritten = event.value;
        this.enqueue({ progress: event.value });
      }
    }
  }

  flush(): Promise<unknown> {
    return this.chain;
  }

  private enqueue(patch: { stage?: string | null; progress?: number | null }): void {
    this.chain = this.chain.then(() => this.write(patch)).catch(() => undefined);
  }
}

async function probeOrReject(file: string) {
  try {
    return await probeAudio(file);
  } catch (err) {
    if (err instanceof MediaError) throw new UploadError(err.message, 400);
    throw err;
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

export function formatDuration(sec: number): string {
  const total = Math.round(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
