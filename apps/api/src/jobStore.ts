import { promises as fs } from "node:fs";
import path from "node:path";
import { JobSchema, type Job } from "@banana/shared";
import { isJobId, type JobPaths } from "./paths.ts";

export type JobPatch = Partial<Omit<Job, "id" | "createdAt" | "updatedAt">>;

/** All reads and writes of job.json go through this interface. */
export interface JobStore {
  /** Load existing jobs from storage. Call once before use. */
  init(): Promise<void>;
  /** All jobs, newest first. */
  list(): Job[];
  get(id: string): Job | undefined;
  create(job: Job): Promise<void>;
  update(id: string, patch: JobPatch): Promise<Job>;
  /** Remove a job and all its files. If a file can't be removed, throws and keeps the job, so it can be tried again. */
  delete(id: string): Promise<void>;
}

/**
 * job.json files under data/jobs/{id}/, with an in-memory copy for fast reads.
 * Writes are atomic (temp file + rename) and serialized per job.
 */
export class FileJobStore implements JobStore {
  private readonly jobs = new Map<string, Job>();
  private readonly writeChains = new Map<string, Promise<void>>();

  constructor(
    private readonly paths: JobPaths,
    private readonly log: Pick<Console, "warn"> = console,
  ) {}

  async init(): Promise<void> {
    this.jobs.clear();
    await fs.mkdir(this.paths.jobsRoot, { recursive: true });
    const entries = await fs.readdir(this.paths.jobsRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !isJobId(entry.name)) continue;
      const file = this.paths.jobJson(entry.name);
      try {
        const parsed = JobSchema.safeParse(JSON.parse(await fs.readFile(file, "utf8")));
        if (!parsed.success || parsed.data.id !== entry.name) {
          this.log.warn(`Skipping invalid ${file}`);
          continue;
        }
        this.jobs.set(parsed.data.id, parsed.data);
      } catch (err) {
        // Folder without job.json: an upload that never finished. Ignore it.
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") this.log.warn(`Skipping unreadable ${file}: ${String(err)}`);
      }
    }
  }

  list(): Job[] {
    return [...this.jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  get(id: string): Job | undefined {
    return this.jobs.get(id);
  }

  async create(job: Job): Promise<void> {
    const valid = JobSchema.parse(job);
    if (this.jobs.has(valid.id)) throw new Error(`Job ${valid.id} already exists`);
    this.jobs.set(valid.id, valid);
    await this.persist(valid.id);
  }

  async update(id: string, patch: JobPatch): Promise<Job> {
    const current = this.jobs.get(id);
    if (!current) throw new Error(`Unknown job ${id}`);
    const next = JobSchema.parse({ ...current, ...patch, id, createdAt: current.createdAt, updatedAt: new Date().toISOString() });
    this.jobs.set(id, next);
    await this.persist(id);
    return next;
  }

  delete(id: string): Promise<void> {
    // In line with the job's writes: earlier ones finish first, and later ones find no job to write.
    return this.enqueue(id, async () => {
      await removeJobFolder(this.paths.dir(id), this.paths.jobJson(id));
      this.jobs.delete(id);
    });
  }

  /** Queue a write of the latest in-memory state; writes for one job never overlap. */
  private persist(id: string): Promise<void> {
    return this.enqueue(id, async () => {
      const job = this.jobs.get(id);
      if (job) await writeJsonAtomic(this.paths.jobJson(id), job);
    });
  }

  private enqueue(id: string, task: () => Promise<void>): Promise<void> {
    const previous = this.writeChains.get(id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    this.writeChains.set(id, next);
    return next;
  }
}

/** job.json goes last: until then the job is still listed after a restart, so a delete that stopped halfway can be finished. */
async function removeJobFolder(dir: string, jobJson: string): Promise<void> {
  // Windows can briefly lock a file (antivirus, indexer), so retry for a moment.
  const options = { recursive: true, force: true, maxRetries: 4, retryDelay: 100 };
  const names = await fs.readdir(dir).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return [];
    throw err;
  });
  for (const name of names) {
    const file = path.join(dir, name);
    if (file !== jobJson) await fs.rm(file, options);
  }
  await fs.rm(dir, options);
}

async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  const tmp = `${file}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
  // Windows can briefly lock a file (antivirus, indexer); retry the rename a few times.
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (attempt >= 5 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw err;
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
}
