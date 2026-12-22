import { execFile } from "node:child_process";
import { existsSync, promises as fs } from "node:fs";
import { BEAT_SCRIPT, DATA_DIR, WORKER_DIR, WORKER_PYTHON } from "./config.ts";
import { FileJobStore } from "./jobStore.ts";
import { JobPaths } from "./paths.ts";

/** `pnpm beats`: finds the beats of finished songs that have no beats.json, without splitting them again. */
async function main(): Promise<void> {
  const paths = new JobPaths(DATA_DIR);
  const store = new FileJobStore(paths);
  await store.init();
  const jobs = store.list();
  if (jobs.some((j) => j.status === "running")) {
    throw new Error("A song is being split, and both need the GPU. Run this again when it is done.");
  }
  const missing = jobs.filter((j) => j.status === "done" && !existsSync(paths.beatsJson(j.id)));
  console.info(missing.length ? `Songs without beats: ${missing.length}` : "No finished song is missing its beats.");
  for (const job of missing) {
    const { ok, result, log } = await findBeats(paths.inputWav(job.id), paths.beatsJson(job.id));
    await fs.appendFile(paths.workerLog(job.id), log);
    console.info(`  ${ok ? "✓" : "✗"} ${job.originalName}: ${result}`);
  }
}

function findBeats(input: string, output: string): Promise<{ ok: boolean; result: string; log: string }> {
  return new Promise((resolve) => {
    execFile(
      WORKER_PYTHON,
      [BEAT_SCRIPT, "--input", input, "--output", output],
      { cwd: WORKER_DIR, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
      (err, stdout, stderr) => resolve({ ok: !err, result: stdout.trim() || err?.message || "no output", log: stderr }),
    );
  });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
