import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { WORKER_DIR, WORKER_PYTHON, WORKER_SCRIPT } from "./config.ts";
import { toolVersion } from "./media.ts";
import { parseWorkerLine } from "./separator.ts";

export interface CheckReport {
  problems: string[];
  info: string[];
}

/** Check ffmpeg, ffprobe and the worker environment. Every problem says what to do. */
export async function runStartupChecks(): Promise<CheckReport> {
  const problems: string[] = [];
  const info: string[] = [];

  for (const tool of ["ffmpeg", "ffprobe"] as const) {
    try {
      info.push(await toolVersion(tool));
    } catch {
      problems.push(`${tool} was not found on PATH. Install ffmpeg and check that \`${tool} -version\` works in a new terminal.`);
    }
  }

  if (!existsSync(WORKER_SCRIPT)) {
    problems.push(`The worker script is missing: ${WORKER_SCRIPT}`);
  } else if (!existsSync(WORKER_PYTHON)) {
    problems.push("The worker's Python environment (worker/.venv) doesn't exist. Run `pnpm setup:worker`.");
  } else {
    const result = await workerCheck();
    problems.push(...result.problems);
    info.push(...result.info);
  }
  return { problems, info };
}

function workerCheck(): Promise<CheckReport> {
  return new Promise((resolve) => {
    execFile(
      WORKER_PYTHON,
      [WORKER_SCRIPT, "--check"],
      { cwd: WORKER_DIR, windowsHide: true, timeout: 120_000, env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
      (err, stdout, stderr) => {
        const event = stdout
          .split(/\r?\n/)
          .map(parseWorkerLine)
          .find((e) => e?.type === "check");
        if (event?.type === "check") {
          resolve({
            problems: event.problems.map((p) => `Worker: ${p}`),
            info: event.ok ? [`Worker: ${event.model ?? "?"} on ${event.device ?? "?"}`] : [],
          });
          return;
        }
        const last = stderr.trim().split(/\r?\n/).at(-1) ?? (err ? err.message : "no output");
        resolve({ problems: [`The worker check didn't run (${last}). Run \`pnpm setup:worker\`.`], info: [] });
      },
    );
  });
}
