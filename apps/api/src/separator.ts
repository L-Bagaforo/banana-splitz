import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream } from "node:fs";
import readline from "node:readline";
import { WorkerEventSchema, type StemName, type WorkerEvent } from "@banana/shared";
import { WORKER_DIR, WORKER_PYTHON, WORKER_SCRIPT } from "./config.ts";

export interface SeparationRequest {
  inputWav: string;
  /** The worker writes {stem}.wav files here. */
  outDir: string;
  /** The worker writes the beat times here, or nothing if it finds no clear beat. */
  beatsFile: string;
  /** Worker stderr (and any non-JSON stdout) is appended here. */
  logFile: string;
}

export interface SeparationResult {
  stems: StemName[];
  model: string | null;
  seconds: number;
}

export interface Separator {
  separate(req: SeparationRequest, onEvent: (event: WorkerEvent) => void): Promise<SeparationResult>;
}

/** A failure whose message is meant for the user. */
export class SeparationFailed extends Error {}

/**
 * Runs a worker process that speaks the JSON-lines protocol on stdout
 * (see worker/separate.py). Started with an argument array, never a shell.
 */
export class ProcessSeparator implements Separator {
  private current: ChildProcess | null = null;

  constructor(
    private readonly command: string,
    private readonly baseArgs: string[],
    private readonly cwd: string,
  ) {}

  separate(req: SeparationRequest, onEvent: (event: WorkerEvent) => void): Promise<SeparationResult> {
    return new Promise((resolve, reject) => {
      const log = createWriteStream(req.logFile, { flags: "a" });
      const stderrTail: string[] = [];
      let done: Extract<WorkerEvent, { type: "done" }> | null = null;
      let workerError: string | null = null;

      const child = spawn(this.command, [...this.baseArgs, "--input", req.inputWav, "--output-dir", req.outDir, "--beats-file", req.beatsFile], {
        cwd: this.cwd,
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8" },
      });
      this.current = child;

      const stdoutLines = readline.createInterface({ input: child.stdout });
      stdoutLines.on("line", (line) => {
        const event = parseWorkerLine(line);
        if (!event) {
          if (line.trim()) log.write(`[stdout, not an event] ${line}\n`);
          return;
        }
        if (event.type === "done") done = event;
        if (event.type === "error") workerError = event.message;
        try {
          onEvent(event);
        } catch (err) {
          log.write(`[api] event handler failed: ${String(err)}\n`);
        }
      });

      const stderrLines = readline.createInterface({ input: child.stderr });
      stderrLines.on("line", (line) => {
        log.write(line + "\n");
        if (line.trim()) {
          stderrTail.push(line.trim());
          if (stderrTail.length > 5) stderrTail.shift();
        }
      });

      const finish = (fn: () => void) => {
        this.current = null;
        log.end(fn);
      };

      child.on("error", (err) => {
        finish(() => reject(new SeparationFailed(`Couldn't start the worker (${err.message}). Run \`pnpm setup:worker\`.`)));
      });

      // "close" fires after stdout/stderr are drained, so every event has been seen.
      child.on("close", (code, signal) => {
        finish(() => {
          if (done && code === 0) {
            const model = typeof done.settings?.["model"] === "string" ? (done.settings["model"] as string) : null;
            resolve({ stems: Object.keys(done.stems) as StemName[], model, seconds: done.seconds });
          } else if (workerError) {
            reject(new SeparationFailed(workerError));
          } else {
            const why = signal ? `was stopped (${signal})` : `exited with code ${code}`;
            const last = stderrTail.at(-1);
            reject(new SeparationFailed(`The worker ${why} without finishing.${last ? ` Last log line: ${last}` : ""}`));
          }
        });
      });
    });
  }

  /** Kill a running worker (used when the API shuts down). */
  stop(): void {
    this.current?.kill();
  }
}

export function parseWorkerLine(line: string): WorkerEvent | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = WorkerEventSchema.safeParse(JSON.parse(trimmed));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function createPythonSeparator(): ProcessSeparator {
  return new ProcessSeparator(WORKER_PYTHON, [WORKER_SCRIPT], WORKER_DIR);
}
