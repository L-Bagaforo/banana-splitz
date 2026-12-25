import { ALLOWED_EXTENSIONS, MAX_UPLOAD_BYTES, type Job } from "@banana/shared";

/** 159.4 → "2:39" */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 42.13 → "0:42.1" */
export function formatTenths(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  return `${formatTime(tenths / 10)}.${tenths % 10}`;
}

/** 116 → "1 min 56 s", 42 → "42 s" */
export function formatSpan(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  return s % 60 === 0 ? `${s / 60} min` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

/** "Racing Into The Night.mp3" → "Racing Into The Night" */
export function songTitle(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "") || fileName;
}

/** "BS-Roformer-SW.ckpt" → "BS-Roformer-SW" */
export function modelName(model: string | null): string | null {
  return model ? model.replace(/\.(ckpt|yaml|th|onnx)$/i, "") : null;
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** 4 → "four songs", 1 → "one song", 20 → "20 songs" */
export function countSongs(n: number): string {
  return `${WORDS[n] ?? String(n)} song${n === 1 ? "" : "s"}`;
}

/** The line under a song's title: "3:59 · six stems", or just "3:59" until it is finished. */
export function songDetail(job: Job): string {
  const time = formatTime(job.durationSec);
  if (job.status !== "done") return time;
  const n = job.stems.length;
  return `${time} · ${WORDS[n] ?? n} stem${n === 1 ? "" : "s"}`;
}

/**
 * Split a server message into its plain first sentence and a quieter rest,
 * so "The song is 11:00 long. The limit is 10:00." can set the second half in italics.
 */
export function splitMessage(message: string): [string, string] {
  const i = message.indexOf(". ");
  if (i === -1) return [message, ""];
  return [message.slice(0, i + 1), message.slice(i + 2)];
}

/** Same checks the API makes on upload, done first so a bad file fails at once. */
export function precheckFile(file: { name: string; size: number }): string | null {
  const ext = /\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase();
  if (!ext || !(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    return `Unsupported file type. Use ${ALLOWED_EXTENSIONS.join(", ")}.`;
  }
  if (file.size > MAX_UPLOAD_BYTES) return `The file is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`;
  if (file.size === 0) return "The file is empty.";
  return null;
}

/** The line shown for a job's status in the library. */
export function statusText(job: Job, jobs: readonly Job[]): string {
  switch (job.status) {
    case "queued": {
      const queued = jobs.filter((j) => j.status === "queued").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const place = queued.findIndex((j) => j.id === job.id) + 1;
      return place <= 1 ? "Queued · next in line" : `Queued · ${place} in line`;
    }
    case "running": {
      const pct = job.progress === null ? "" : ` · ${Math.round(job.progress * 100)}%`;
      switch (job.stage) {
        case "separating":
          return `Separating${pct}`;
        case "retrying":
          return `Retrying with less memory${pct}`;
        case "guitar":
          return `Refining the guitar${pct}`;
        case "beats":
          return "Finding the beat";
        case "checking":
          return "Checking the stems";
        case "previews":
          return "Making previews";
        default:
          return "Starting";
      }
    }
    case "done":
      return "Done";
    case "failed":
      return "Failed";
  }
}
