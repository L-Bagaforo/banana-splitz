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

  /** Queue a write of the latest in-memory state; writes for one job never overlap. */
  private persist(id: string): Promise<void> {
    const previous = this.writeChains.get(id) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => {
        const job = this.jobs.get(id);
        return job ? writeJsonAtomic(this.paths.jobJson(id), job) : undefined;
      });
    this.writeChains.set(id, next);
    return next;
  }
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
