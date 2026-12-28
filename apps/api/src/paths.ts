import path from "node:path";
import { ALLOWED_EXTENSIONS, STEMS, type StemName } from "@banana/shared";

/**
 * The single place that turns job ids and stem names into file paths.
 * Only server-generated UUIDs and the fixed stem/extension lists ever reach a path.
 */

const JOB_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type AllowedExtension = (typeof ALLOWED_EXTENSIONS)[number];

export function isJobId(id: string): boolean {
  return JOB_ID_RE.test(id);
}

export function isStemName(name: string): name is StemName {
  return (STEMS as readonly string[]).includes(name);
}

export function isAllowedExtension(ext: string): ext is AllowedExtension {
  return (ALLOWED_EXTENSIONS as readonly string[]).includes(ext);
}

export class JobPaths {
  readonly jobsRoot: string;

  constructor(dataDir: string) {
    this.jobsRoot = path.join(path.resolve(dataDir), "jobs");
  }

  dir(id: string): string {
    if (!isJobId(id)) throw new Error(`Invalid job id: ${JSON.stringify(id)}`);
    return path.join(this.jobsRoot, id);
  }

  jobJson(id: string): string {
    return path.join(this.dir(id), "job.json");
  }

  original(id: string, ext: AllowedExtension): string {
    if (!isAllowedExtension(ext)) throw new Error(`Invalid extension: ${ext}`);
    return path.join(this.dir(id), `original.${ext}`);
  }

  inputWav(id: string): string {
    return path.join(this.dir(id), "input.wav");
  }

  stemsDir(id: string): string {
    return path.join(this.dir(id), "stems");
  }

  stemWav(id: string, stem: StemName): string {
    if (!isStemName(stem)) throw new Error(`Invalid stem: ${stem}`);
    return path.join(this.stemsDir(id), `${stem}.wav`);
  }

  previewsDir(id: string): string {
    return path.join(this.dir(id), "previews");
  }

  previewMp3(id: string, stem: StemName): string {
    if (!isStemName(stem)) throw new Error(`Invalid stem: ${stem}`);
    return path.join(this.previewsDir(id), `${stem}.mp3`);
  }

  beatsJson(id: string): string {
    return path.join(this.dir(id), "beats.json");
  }

  workerLog(id: string): string {
    return path.join(this.dir(id), "worker.log");
  }
}
