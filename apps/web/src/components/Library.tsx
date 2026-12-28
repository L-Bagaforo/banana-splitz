import type { Job } from "@banana/shared";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { countSongs, pad2, songDetail, songTitle, statusText } from "@/lib/format";
import { ConfirmDialog } from "./ConfirmDialog";
import { API_UNREACHABLE, ErrorText } from "./ErrorText";
import { Hairline } from "./Hairline";
import { Stems } from "./Stems";

type Props = {
  jobs: Job[] | undefined;
  failed: boolean;
  /** Id of the song to start with open, or null for the newest finished one. */
  openFirst: string | null;
  onSeen: (ids: string[]) => void;
  /** Deletes a song for good; rejects with a message for the page. */
  onDelete: (id: string) => Promise<void>;
};

export function Library({ jobs, failed, openFirst, onSeen, onDelete }: Props) {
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

  // The song to delete. It stays here after the box closes, which still shows its title while fading out.
  const [target, setTarget] = useState<Job | null>(null);
  const [asking, setAsking] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLOListElement>(null);
  /** After a delete, until its row is gone: the songs that could get the focus, nearest first. */
  const focusNext = useRef<string[] | null>(null);

  const ask = (job: Job) => {
    setTarget(job);
    setAsking(true);
  };
  const confirmDelete = async () => {
    if (!jobs || !target) return;
    // Stop the song and free its audio first. Nothing else opens in its place.
    if (target.id === open) flushSync(() => setOpen(null));
    const ids = jobs.map((j) => j.id);
    const index = ids.indexOf(target.id);
    await onDelete(target.id);
    focusNext.current = [...ids.slice(index + 1), ...ids.slice(0, Math.max(0, index)).reverse()];
    setAsking(false);
  };
  // The button that opened the box is gone with its row, so the focus moves to the next song that has one.
  useLayoutEffect(() => {
    if (!focusNext.current || asking || jobs?.some((j) => j.id === target?.id)) return;
    const next = focusNext.current
      .map((id) => list.current?.querySelector<HTMLElement>(`[data-song="${id}"] button`))
      .find((button) => button);
    focusNext.current = null;
    (next ?? heading.current)?.focus({ preventScroll: true });
  }, [jobs, asking, target]);

  // Songs whose stems or error are on screen here.
  const seen = jobs?.filter((j) => j.status === "failed" || (j.status === "done" && j.id === open)).map((j) => j.id).join(" ");
  useEffect(() => {
    if (seen) onSeen(seen.split(" "));
  }, [seen, onSeen]);

  return (
    <section className="px-[clamp(22px,4vw,56px)] pt-24 pb-32">
      <div className="mx-auto max-w-page">
        <div className="mb-9 flex flex-wrap items-end gap-x-8 gap-y-4">
          <h1 ref={heading} tabIndex={-1} className="font-serif text-[clamp(36px,4vw,54px)] leading-none font-normal">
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
          <ol ref={list}>
            {jobs.map((job, i) => (
              <Fragment key={job.id}>
                <JobRow job={job} number={jobs.length - i} jobs={jobs} open={job.id === open} onToggle={(button) => toggle(job.id, button)} onDelete={() => ask(job)} />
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

      <ConfirmDialog
        open={asking}
        title={`Delete “${target ? songTitle(target.originalName) : ""}”?`}
        busyLabel="Deleting…"
        onConfirm={confirmDelete}
        onCancel={() => setAsking(false)}
      >
        {target?.status === "done" ? "The song and its six stems" : "The song"} will be removed from this PC. This can’t be undone.
      </ConfirmDialog>
    </section>
  );
}

type RowProps = { job: Job; number: number; jobs: Job[]; open: boolean; onToggle: (button: HTMLElement) => void; onDelete: () => void };

function JobRow({ job, number, jobs, open, onToggle, onDelete }: RowProps) {
  const title = songTitle(job.originalName);
  const done = job.status === "done";
  return (
    <li
      data-song={job.id}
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
        <span className="grid justify-items-end">
          <Button variant="quiet" size="sm" onClick={(e) => onToggle(e.currentTarget)} aria-expanded={open}>
            {open ? "Close ↑" : "Open ↓"}
          </Button>
          <DeleteButton title={title} onClick={onDelete} />
        </span>
      ) : (
        <span className="grid min-w-0 gap-3 wrap-anywhere max-md:col-start-2">
          <span className={`label ${job.status === "running" ? "text-ink" : "text-ink/62"}`}>{statusText(job, jobs)}</span>
          {job.status === "running" ? (
            <Hairline value={job.progress ?? 0} label={`Progress of ${title}`} />
          ) : job.status === "queued" ? (
            <span aria-hidden="true" className="block h-px bg-ink/18" />
          ) : (
            <>
              <span className="font-serif text-[15px] leading-snug text-ink/62 italic">{job.error ?? "Something went wrong."}</span>
              <DeleteButton title={title} onClick={onDelete} />
            </>
          )}
        </span>
      )}
    </li>
  );
}

/** Quiet like Open, but the mouse fills it with the red of a mute button. The fill sticks out, so the text lines up with Open. */
function DeleteButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <Button
      variant="quiet"
      size="sm"
      aria-label={`Delete ${title}`}
      className="relative isolate -mr-3 justify-self-end px-3 before:absolute before:-inset-px before:-z-10 before:origin-bottom before:scale-y-0 before:bg-red before:transition-transform before:duration-250 before:ease-out hover:text-bg hover:before:scale-y-100 motion-reduce:before:transition-none"
      onClick={onClick}
    >
      Delete
    </Button>
  );
}
