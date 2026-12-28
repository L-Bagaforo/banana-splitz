import type { Job } from "@banana/shared";
import type { UploadState } from "./useUpload";

export type SplitStage =
  | { kind: "drop" }
  | { kind: "uploading"; upload: Extract<UploadState, { kind: "uploading" | "checking" }> }
  /** The short animation after an upload, before the song's progress. */
  | { kind: "loading"; job: Job }
  | { kind: "separating"; job: Job }
  | { kind: "done"; job: Job }
  | { kind: "failed"; message: string; jobId: string | null }
  /** Waiting for the first job list. */
  | { kind: "pending" }
  | { kind: "offline" };

export type SplitInput = {
  /** The address's query: `job=ID`, `new` or empty. */
  search: string;
  jobs: readonly Job[] | undefined;
  jobsFailed: boolean;
  upload: UploadState;
  /** Songs followed since they were queued whose result hasn't been on screen. */
  unseen: ReadonlySet<string>;
};

export const isActive = (job: Job) => job.status === "queued" || job.status === "running";

/** What /split shows, and the job id to put in the address when it isn't there yet. */
export function resolveSplit(input: SplitInput): { stage: SplitStage; goTo: string | null } {
  const { jobs, jobsFailed, upload } = input;
  const params = new URLSearchParams(input.search);

  const id = params.get("job");
  if (id) return { stage: jobStage(id, input), goTo: null };

  if (upload.kind === "uploading" || upload.kind === "checking") return { stage: { kind: "uploading", upload }, goTo: null };
  if (upload.kind === "error") return { stage: { kind: "failed", message: upload.message, jobId: null }, goTo: null };

  const next = nextJob(input, params.has("new"));
  if (next) return { stage: jobStage(next.id, input), goTo: next.id };

  const waiting = !params.has("new") && !jobs && !jobsFailed;
  return { stage: { kind: waiting ? "pending" : "drop" }, goTo: null };
}

/** A job from the list. The upload's own copy only counts until the list has loaded: after that, a missing song was deleted. */
function findJob(id: string, { jobs, upload }: SplitInput): Job | undefined {
  if (jobs) return jobs.find((j) => j.id === id);
  return upload.kind === "finished" && upload.job.id === id ? upload.job : undefined;
}

/** The song to follow when the address names none. */
function nextJob(input: SplitInput, onlyUpload: boolean): Job | undefined {
  const { jobs = [], upload, unseen } = input;
  if (upload.kind === "finished") {
    const uploaded = findJob(upload.job.id, input);
    if (uploaded && (isActive(uploaded) || unseen.has(uploaded.id))) return uploaded;
  }
  if (onlyUpload) return undefined;
  return (
    jobs.find((j) => j.status === "running") ??
    jobs.filter((j) => j.status === "queued").sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ??
    jobs.filter((j) => unseen.has(j.id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  );
}

function jobStage(id: string, input: SplitInput): SplitStage {
  const { jobs, jobsFailed, upload } = input;
  const job = findJob(id, input);
  if (!job) {
    if (jobs) return { kind: "failed", message: "That song isn't in the library.", jobId: id };
    return { kind: jobsFailed ? "offline" : "pending" };
  }
  if (job.status === "done") return { kind: "done", job };
  if (job.status === "failed") return { kind: "failed", message: job.error ?? "Something went wrong.", jobId: id };
  return { kind: upload.kind === "finished" && upload.job.id === id ? "loading" : "separating", job };
}
