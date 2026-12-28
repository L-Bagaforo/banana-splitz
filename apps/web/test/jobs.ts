import { STEMS, type Job } from "@banana/shared";

/** A job as the API lists it, finished unless told otherwise. `letter` (a to f) gives it an id of its own. */
export function job(letter: string, about: Partial<Job> = {}): Job {
  const done = (about.status ?? "done") === "done";
  return {
    id: `${letter.repeat(8)}-0000-4000-8000-000000000000`,
    originalName: `Song ${letter.toUpperCase()}.mp3`,
    status: "done",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    durationSec: 100,
    stage: null,
    progress: null,
    error: null,
    stems: done ? [...STEMS] : [],
    model: done ? "BS-Roformer-SW.ckpt" : null,
    processingSec: done ? 60 : null,
    timeSignature: null,
    ...about,
  };
}
