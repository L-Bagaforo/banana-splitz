import type { Job } from "@banana/shared";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { countSongs, pad2, songDetail, songTitle, statusText } from "@/lib/format";
import { API_UNREACHABLE, ErrorText } from "./ErrorText";
import { Hairline } from "./Hairline";
import { Stems } from "./Stems";

type Props = {
  jobs: Job[] | undefined;
  failed: boolean;
  /** Id of the song to start with open, or null for the newest finished one. */
  openFirst: string | null;
  onSeen: (ids: string[]) => void;
};

export function Library({ jobs, failed, openFirst, onSeen }: Props) {
  // One song is open at a time, since its decoded stems take a lot of memory.
  // undefined = nothing opened or closed yet: open the newest finished song, then stay on it.
  const [open, setOpen] = useState<string | null | undefined>(openFirst ?? undefined);
  const newestDone = jobs?.find((j) => j.status === "done");
  if (open === undefined && newestDone) setOpen(newestDone.id);

  // Closing a panel above the clicked button would pull that button off the screen, so scroll along with it.
  const clicked = useRef<{ button: HTMLElement; top: number } | null>(null);
  const toggle = (id: string, button: HTMLElement) => {
    clicked.current = { button, top: button.getBoundingClientRect().top };
    setOpen(id === open ? null : id);
  };
  useLayoutEffect(() => {
    if (!clicked.current) return;
    const { button, top } = clicked.current;
    clicked.current = null;
    window.scrollBy(0, button.getBoundingClientRect().top - top);
  }, [open]);

  // Songs whose stems or error are on screen here.
  const seen = jobs?.filter((j) => j.status === "failed" || (j.status === "done" && j.id === open)).map((j) => j.id).join(" ");
  useEffect(() => {
    if (seen) onSeen(seen.split(" "));
  }, [seen, onSeen]);

  return (
    <section className="px-[clamp(22px,4vw,56px)] pt-24 pb-32">
      <div className="mx-auto max-w-page">
        <div className="mb-9 flex flex-wrap items-end gap-x-8 gap-y-4">
          <h1 className="font-serif text-[clamp(36px,4vw,54px)] leading-none font-normal">
            Library {jobs && <em className="text-ink/62">— {countSongs(jobs.length)}</em>}
          </h1>
          <span className="label ml-auto text-ink/62 max-sm:ml-0">One at a time · newest first</span>
        </div>

        {failed ? (
          <div className="border-t border-ink/40 pt-7">
            <ErrorText message={API_UNREACHABLE} />
          </div>
        ) : !jobs ? (
          <p className="label border-t border-ink/40 pt-7 text-ink/55">Loading…</p>
        ) : jobs.length === 0 ? (
          <p className="border-t border-ink/40 pt-7 font-serif text-[26px]">
            Nothing here yet.{" "}
            <Link href="/split" className="text-ink/62 italic underline decoration-1 underline-offset-4 transition-colors duration-250 hover:text-ink">
              Drop a song.
            </Link>
          </p>
        ) : (
          <ol>
            {jobs.map((job, i) => (
              <Fragment key={job.id}>
                <JobRow job={job} number={jobs.length - i} jobs={jobs} open={job.id === open} onToggle={(button) => toggle(job.id, button)} />
                {job.status === "done" && job.id === open && (
                  <li className="list-none">
                    <Stems job={job} />
                  </li>
                )}
              </Fragment>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

type RowProps = { job: Job; number: number; jobs: Job[]; open: boolean; onToggle: (button: HTMLElement) => void };

function JobRow({ job, number, jobs, open, onToggle }: RowProps) {
  const title = songTitle(job.originalName);
  const done = job.status === "done";
  return (
    <li
      className={`mx-auto grid max-w-200 items-center gap-x-7 gap-y-3 border-b border-ink/18 py-6 first:border-t first:border-t-ink/40 ${
        done ? "grid-cols-[48px_minmax(0,1fr)_auto] max-sm:grid-cols-[32px_minmax(0,1fr)_auto] max-sm:gap-x-4" : "grid-cols-[48px_minmax(0,1fr)_250px] max-md:grid-cols-[32px_minmax(0,1fr)] max-sm:gap-x-4"
      }`}
    >
      <span className="font-serif text-[15px] text-ink/55 italic">{pad2(number)}</span>
      <span className="min-w-0 font-serif text-[26px] leading-tight break-words">
        {title}
        <em className="mt-1 block text-lg text-ink/62">{songDetail(job)}</em>
      </span>
      {done ? (
        <Button variant="quiet" size="sm" onClick={(e) => onToggle(e.currentTarget)} aria-expanded={open}>
          {open ? "Close ↑" : "Open ↓"}
        </Button>
      ) : (
        <span className="grid min-w-0 gap-3 wrap-anywhere max-md:col-start-2">
          <span className={`label ${job.status === "running" ? "text-ink" : "text-ink/62"}`}>{statusText(job, jobs)}</span>
          {job.status === "running" ? (
            <Hairline value={job.progress ?? 0} label={`Progress of ${title}`} />
          ) : job.status === "queued" ? (
            <span aria-hidden="true" className="block h-px bg-ink/18" />
          ) : (
            <span className="font-serif text-[15px] leading-snug text-ink/62 italic">{job.error ?? "Something went wrong."}</span>
          )}
        </span>
      )}
    </li>
  );
}
