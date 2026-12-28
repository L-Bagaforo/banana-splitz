import { ApiErrorSchema, BeatsSchema, JobListSchema, JobSchema, type Beats, type Job, type StemName, type TimeSignature } from "@banana/shared";
import { evenBeats } from "./evenBeats";

export async function fetchJobs(): Promise<Job[]> {
  const res = await fetch("/jobs");
  if (!res.ok) throw new Error(`The API answered ${res.status}.`);
  return JobListSchema.parse(await res.json());
}

export async function fetchHealth(): Promise<boolean> {
  const res = await fetch("/health");
  return res.ok;
}

export function stemUrl(jobId: string, stem: StemName, kind: "mp3" | "wav"): string {
  return `/jobs/${encodeURIComponent(jobId)}/stems/${stem}.${kind}`;
}

/** The song's beats, evened out where the detector lost the pulse, or null if none were found. */
export async function fetchBeats(jobId: string, signal: AbortSignal): Promise<Beats | null> {
  const res = await fetch(`/jobs/${encodeURIComponent(jobId)}/beats`, { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`The API answered ${res.status}.`);
  return evenBeats(BeatsSchema.parse(await res.json()));
}

/** DELETE /jobs/:id. A song that is already gone counts as deleted. Rejects with an Error whose message is for the page. */
export async function requestDelete(jobId: string): Promise<void> {
  const res = await fetch(`/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" }).catch(() => null);
  if (res?.status === 204 || res?.status === 404) return;
  throw await explain(res);
}

/** PATCH /jobs/:id. null goes back to the detected one. Rejects with an Error whose message is for the page. */
export async function requestTimeSignature(jobId: string, timeSignature: TimeSignature | null): Promise<Job> {
  const res = await fetch(`/jobs/${encodeURIComponent(jobId)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ timeSignature }),
  }).catch(() => null);
  if (res?.ok) return JobSchema.parse(await res.json());
  throw await explain(res);
}

/** The error for a request that failed, or got no answer (null). */
async function explain(res: Response | null): Promise<Error> {
  // The API explains every error as JSON, so anything else comes from the dev server's proxy.
  const err = ApiErrorSchema.safeParse(await res?.json().catch(() => null));
  return new Error(err.success ? err.data.error : "Couldn't reach the API. Is `pnpm dev` running?");
}

export type UploadProgress = { loaded: number; total: number };

/**
 * POST /jobs as multipart. Uses XMLHttpRequest because fetch can't report upload progress.
 * Resolves with the created job; rejects with an Error whose message is the API's own.
 */
export function uploadSong(file: File, onProgress: (p: UploadProgress) => void): Promise<Job> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/jobs");
    xhr.upload.onprogress = (e) => onProgress({ loaded: e.loaded, total: e.lengthComputable ? e.total : file.size });
    xhr.onerror = () => reject(new Error("Couldn't reach the API. Is `pnpm dev` running?"));
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // fall through to the status-based message
      }
      if (xhr.status === 201) {
        const job = JobSchema.safeParse(body);
        if (job.success) return resolve(job.data);
      }
      const err = ApiErrorSchema.safeParse(body);
      reject(new Error(err.success ? err.data.error : `The upload failed (${xhr.status}).`));
    };
    const form = new FormData();
    form.append("file", file, file.name);
    xhr.send(form);
  });
}
