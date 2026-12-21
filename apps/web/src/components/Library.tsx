import type { Job } from "@banana/shared";
import { Fragment, useState } from "react";
import { Button } from "@/components/ui/button";
import { countSongs, formatTime, pad2, songTitle, statusText } from "@/lib/format";
import { Hairline } from "./Hero";
import { Stems } from "./Stems";

type Props = { jobs: Job[] | undefined; error: Error | null };

export function Library({ jobs, error }: Props) {
  // null = nobody has opened or closed anything yet: show the newest finished song.
  const [open, setOpen] = useState<Set<string> | null>(null);
  const newestDone = jobs?.find((j) => j.status === "done");
  const isOpen = (id: string) => (open ?? new Set(newestDone ? [newestDone.id] : [])).has(id);
  const toggle = (id: string) => {
    const next = new Set(open ?? (newestDone ? [newestDone.id] : []));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };

  return (
    <section id="library" className="border-t border-ink/18 px-[clamp(22px,4vw,56px)] pt-24 pb-32">
      <div className="mb-9 flex flex-wrap items-end gap-x-8 gap-y-4">
        <h2 className="font-serif text-[clamp(36px,4vw,54px)] leading-none font-normal">
          Library {jobs && <em className="text-ink/62">— {countSongs(jobs.length)}</em>}
        </h2>
        <span className="label ml-auto text-ink/62 max-sm:ml-0">One at a time · newest first</span>
      </div>

      {error ? (
        <p role="alert" className="border-t border-ink/40 pt-7 font-serif text-[26px]">
          Can’t reach the API. <em className="text-ink/62">Is `pnpm dev` running?</em>
        </p>
      ) : !jobs ? (
        <p className="label border-t border-ink/40 pt-7 text-ink/55">Loading…</p>
      ) : jobs.length === 0 ? (
        <p className="border-t border-ink/40 pt-7 font-serif text-[26px]">
          Nothing here yet. <em className="text-ink/62">Drop a song above.</em>
        </p>
      ) : (
        <ol className="border-t border-ink/40">
          {jobs.map((job, i) => (
            <Fragment key={job.id}>
              <JobRow job={job} number={jobs.length - i} jobs={jobs} open={isOpen(job.id)} onToggle={() => toggle(job.id)} />
              {job.status === "done" && isOpen(job.id) && (
                <li className="list-none">
                  <Stems job={job} />
                </li>
              )}
            </Fragment>
          ))}
        </ol>
      )}
    </section>
  );
}

type RowProps = { job: Job; number: number; jobs: Job[]; open: boolean; onToggle: () => void };

function JobRow({ job, number, jobs, open, onToggle }: RowProps) {
  const active = job.status === "running";
  return (
    <li className="grid grid-cols-[48px_minmax(0,1fr)_250px_240px] items-center gap-x-7 gap-y-3 border-b border-ink/18 py-6.5 max-md:grid-cols-[32px_minmax(0,1fr)]">
      <span className="font-serif text-[15px] text-ink/55 italic">{pad2(number)}</span>
      <span className="min-w-0 font-serif text-[26px] leading-tight break-words">
        {songTitle(job.originalName)} <em className="text-lg text-ink/62">{formatTime(job.durationSec)}</em>
      </span>
      <span className={`label max-md:col-start-2 ${active ? "text-ink" : "text-ink/62"}`}>{statusText(job, jobs)}</span>
      <span className="max-md:col-start-2">
        {job.status === "running" ? (
          <Hairline value={job.progress ?? 0} label={`Progress of ${songTitle(job.originalName)}`} />
        ) : job.status === "queued" ? (
          <span aria-hidden="true" className="block h-px bg-ink/18" />
        ) : job.status === "done" ? (
          <span className="flex justify-end max-md:justify-start">
            <Button variant="quiet" size="sm" onClick={onToggle} aria-expanded={open}>
              {open ? "Close ↑" : "Open ↓"}
            </Button>
          </span>
        ) : (
          <span className="font-serif text-[15px] leading-snug text-ink/62 italic">{job.error ?? "Something went wrong."}</span>
        )}
      </span>
    </li>
  );
}
