import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { runStartupChecks } from "./checks.ts";
import { API_HOST, API_PORT, DATA_DIR, DEFAULT_LIMITS } from "./config.ts";
import { JobService } from "./jobs.ts";
import { FileJobStore } from "./jobStore.ts";
import { JobPaths } from "./paths.ts";
import { createPythonSeparator } from "./separator.ts";

async function main(): Promise<void> {
  console.info("Banana Splitz API: checking ffmpeg, ffprobe and the worker…");
  const { problems, info } = await runStartupChecks();
  for (const line of info) console.info(`  ✓ ${line}`);
  if (problems.length) {
    console.error("\nThe API can't start until these are fixed:");
    for (const p of problems) console.error(`  ✗ ${p}`);
    process.exit(1);
  }

  const paths = new JobPaths(DATA_DIR);
  const store = new FileJobStore(paths);
  await store.init();

  const separator = createPythonSeparator();
  const jobs = new JobService({ store, paths, separator, limits: DEFAULT_LIMITS });
  const interrupted = await jobs.failInterruptedJobs();
  if (interrupted) console.info(`  Marked ${interrupted} interrupted job(s) as failed.`);

  const app = createApp(jobs, paths);
  const server = serve({ fetch: app.fetch, hostname: API_HOST, port: API_PORT }, (addr) => {
    console.info(`  Listening on http://${addr.address}:${addr.port} (data: ${DATA_DIR})`);
  });

  const shutdown = () => {
    separator.stop();
    server.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("exit", () => separator.stop());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
