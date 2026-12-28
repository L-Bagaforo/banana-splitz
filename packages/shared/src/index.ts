import { z } from "zod";

// ---- Stems ---------------------------------------------------------------

export const STEMS = ["vocals", "drums", "bass", "guitar", "keys", "other"] as const;
export const StemNameSchema = z.enum(STEMS);
export type StemName = z.infer<typeof StemNameSchema>;

export const STEM_LABELS: Record<StemName, string> = {
  vocals: "Vocals",
  drums: "Drums",
  bass: "Bass",
  guitar: "Guitar",
  keys: "Keys",
  other: "Other",
};

// ---- Upload rules (shared so the web page can pre-check) -----------------

export const ALLOWED_EXTENSIONS = ["mp3", "wav", "flac", "m4a", "ogg"] as const;
export const MAX_UPLOAD_BYTES = 150 * 1024 * 1024;
export const MAX_DURATION_SEC = 10 * 60;

// ---- Time signatures -------------------------------------------------------

export const TIME_SIGNATURES = ["2/4", "3/4", "4/4", "5/4", "6/8", "7/8", "12/8"] as const;
export const TimeSignatureSchema = z.enum(TIME_SIGNATURES);
export type TimeSignature = z.infer<typeof TimeSignatureSchema>;

// ---- Jobs ----------------------------------------------------------------

export const JobStatusSchema = z.enum(["queued", "running", "done", "failed"]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const JobSchema = z.object({
  id: z.uuid(),
  /** The uploaded file's name. Display text only; never used in a path. */
  originalName: z.string(),
  status: JobStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  durationSec: z.number().nonnegative(),
  /** Worker stage while running, e.g. "separating" or "previews". */
  stage: z.string().nullable(),
  /** Separation progress 0..1, null when unknown (stage-only progress). */
  progress: z.number().min(0).max(1).nullable(),
  error: z.string().nullable(),
  /** Stems available for playback and download (set when done). */
  stems: z.array(StemNameSchema),
  model: z.string().nullable(),
  /** Wall-clock separation time in seconds (set when done). */
  processingSec: z.number().nonnegative().nullable(),
  /** The user's correction, or null to go by the detected beats. It has a default for songs from before this field. */
  timeSignature: TimeSignatureSchema.nullable().default(null),
});
export type Job = z.infer<typeof JobSchema>;

export const JobListSchema = z.array(JobSchema);

/** Body of PATCH /jobs/:id. */
export const JobPatchSchema = z.object({ timeSignature: TimeSignatureSchema.nullable() });

/** data/jobs/{id}/beats.json, written by worker/beat_pass.py. Times are in seconds. */
export const BeatsSchema = z.object({
  /** For display only: the tempo can drift, so clicks follow `beats`. */
  bpm: z.number().positive(),
  beats: z.array(z.number().nonnegative()).min(1),
  /** The first beat of each bar. Each one is also in `beats`. */
  downbeats: z.array(z.number().nonnegative()),
});
export type Beats = z.infer<typeof BeatsSchema>;

export const ApiErrorSchema = z.object({ error: z.string() });
export type ApiError = z.infer<typeof ApiErrorSchema>;

// ---- Worker protocol (worker/separate.py stdout, one JSON object per line)

const StemStatsSchema = z.object({
  finite: z.boolean(),
  rms_db: z.number().nullable(),
  peak: z.number().nullable(),
});

export const WorkerEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("stage"),
    stage: z.string(),
    settings: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({ type: z.literal("progress"), value: z.number().min(0).max(1) }),
  z.object({
    type: z.literal("done"),
    stems: z.partialRecord(StemNameSchema, z.string()),
    stats: z.partialRecord(StemNameSchema, StemStatsSchema).optional(),
    seconds: z.number(),
    settings: z.record(z.string(), z.unknown()).optional(),
    device: z.string().optional(),
    peak_vram_mb: z.number().optional(),
    peak_vram_reserved_mb: z.number().optional(),
  }),
  z.object({ type: z.literal("error"), message: z.string() }),
  z.object({
    type: z.literal("check"),
    ok: z.boolean(),
    problems: z.array(z.string()),
    device: z.string().nullable().optional(),
    model: z.string().nullable().optional(),
  }),
]);
export type WorkerEvent = z.infer<typeof WorkerEventSchema>;
