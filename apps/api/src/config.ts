import path from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_DURATION_SEC, MAX_UPLOAD_BYTES } from "@banana/shared";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export const API_HOST = "127.0.0.1";
export const API_PORT = Number(process.env.BANANA_API_PORT ?? 8787);

export const DATA_DIR = process.env.BANANA_DATA_DIR ?? path.join(REPO_ROOT, "data");
export const WORKER_DIR = path.join(REPO_ROOT, "worker");
export const WORKER_SCRIPT = path.join(WORKER_DIR, "separate.py");
export const BEAT_SCRIPT = path.join(WORKER_DIR, "beat_pass.py");
export const WORKER_PYTHON =
  process.platform === "win32"
    ? path.join(WORKER_DIR, ".venv", "Scripts", "python.exe")
    : path.join(WORKER_DIR, ".venv", "bin", "python");

export interface Limits {
  maxUploadBytes: number;
  maxDurationSec: number;
}

export const DEFAULT_LIMITS: Limits = {
  maxUploadBytes: MAX_UPLOAD_BYTES,
  maxDurationSec: MAX_DURATION_SEC,
};
