import { ApiErrorSchema, JobListSchema, JobSchema, type Job, type StemName } from "@banana/shared";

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
