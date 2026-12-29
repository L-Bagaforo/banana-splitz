import type { Job } from "@banana/shared";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { countSongs, songDetail, songTitle, statusText } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "./ConfirmDialog";
import { API_UNREACHABLE, ErrorText } from "./ErrorText";
import { Hairline } from "./Hairline";
import { Stems } from "./Stems";
import { icon, quiet } from "./StepButton";

type Props = {
  jobs: Job[] | undefined;
  failed: boolean;
  /** Id of the song to start with. The newest finished one if this is null, or not a finished song. */
  openFirst: string | null;
  onSeen: (ids: string[]) => void;
  /** Deletes a song for good; rejects with a message for the page. */
  onDelete: (id: string) => Promise<void>;
};

export function Library({ jobs, failed, openFirst, onSeen, onDelete }: Props) {
  // One song is open at a time, since its decoded stems take a lot of memory.
  // undefined = no finished song yet, null = the open one was deleted: choosing the next is up to the user.
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const finished = jobs?.filter((j) => j.status === "done") ?? [];
  const first = finished.find((j) => j.id === openFirst) ?? finished[0];
  if (open === undefined && first) setOpen(first.id);
  const selected = finished.find((j) => j.id === open);

  // Without a finished song there is no workspace, only what the list says.
  const needed = !!jobs && finished.length === 0;
  /** Whether the sidebar is shown, over the workspace. It opens by itself while it is all there is to see. */
  const [browsing, setBrowsing] = useState(needed);
  const [lastNeeded, setLastNeeded] = useState(needed);
  if (lastNeeded !== needed) {
    setLastNeeded(needed);
    if (needed) setBrowsing(true);
  }
  const aside = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const ids = useId();

  const workspace = useRef<HTMLDivElement>(null);
  const songHeading = useRef<HTMLHeadingElement>(null);
  const select = (id: string) => {
    flushSync(() => {
      setOpen(id);
      setBrowsing(false);
    });
    workspace.current!.scrollTop = 0;
    songHeading.current?.focus({ preventScroll: true });
  };
  const uncover = () => {
    flushSync(() => setBrowsing(false));
    toggle.current?.focus();
  };
  const browse = () => {
    flushSync(() => setBrowsing(true));
    // The button for this is gone now, so the keyboard goes on in the list.
    songButton(first?.id)?.focus();
  };
  // However the sidebar closes, the focus doesn't stay in it.
  useLayoutEffect(() => {
    if (!browsing && aside.current?.contains(document.activeElement)) toggle.current?.focus();
  }, [browsing]);

  // The song to delete. It stays here after the box closes, which still shows its title while fading out.
  const [target, setTarget] = useState<Job | null>(null);
  const [asking, setAsking] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const songButton = (id: string | undefined) => aside.current?.querySelector<HTMLElement>(`[data-song="${id}"] button`);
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
      .map(songButton)
      .find((button) => button);
    focusNext.current = null;
    (next ?? heading.current)?.focus();
  }, [jobs, asking, target]);

  // Escape in the delete box only closes the box.
  useEffect(() => {
    if (!browsing || asking) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") uncover();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  // Songs whose stems or error are on screen here.
  const seen = jobs?.filter((j) => (j.status === "failed" && browsing) || j.id === selected?.id).map((j) => j.id).join(" ");
  useEffect(() => {
    if (seen) onSeen(seen.split(" "));
  }, [seen, onSeen]);

  return (
    // As tall as what the nav leaves of the window (App.tsx), so the sidebar and the workspace each scroll on their own.
    <section data-full-height className="relative flex h-full overflow-hidden">
      <h1 className="sr-only">Library</h1>
      {/* Stays in place above the sidebar, so it can be clicked again without moving the mouse. */}
      <button
        ref={toggle}
        type="button"
        aria-label={browsing ? "Hide songs" : "Show songs"}
        title={browsing ? "Hide songs" : "Show songs"}
        aria-expanded={browsing}
        aria-controls={`${ids}-songs`}
        className={cn(quiet, "absolute top-2 left-3 z-30 grid size-10 place-items-center")}
        onClick={() => setBrowsing(!browsing)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true" className={cn(icon, "size-5 stroke-1")}>
          <path d="M1.5 2.5h13v11h-13zM6 2.5v11" />
        </svg>
      </button>

      <aside
        ref={aside}
        id={`${ids}-songs`}
        aria-labelledby={`${ids}-heading`}
        inert={!browsing}
        className={cn(
          "absolute inset-y-0 left-0 z-20 flex w-75 flex-col border-r border-ink/18 bg-bg duration-250 ease-gentle motion-reduce:transition-none",
          // Only closing waits with the visibility: a hidden list couldn't take the focus while it opens.
          browsing ? "transition-[translate]" : "invisible -translate-x-full transition-[translate,visibility]",
        )}
      >
        <div className="mx-5.5 flex h-14 shrink-0 items-center border-b border-ink/40 pl-8.5">
          {/* Faint or gone while it slides through the button: it comes in last and goes first. */}
          <h2
            ref={heading}
            id={`${ids}-heading`}
            tabIndex={-1}
            className={cn("font-serif text-xl whitespace-nowrap transition-opacity ease-gentle motion-reduce:transition-none", browsing ? "delay-150 duration-100" : "opacity-0 duration-75")}
          >
            Library {jobs && <em className="text-ink/62">— {countSongs(jobs.length)}</em>}
          </h2>
        </div>
        <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto overscroll-contain px-5.5 pb-8">
          {jobs?.length === 0 ? (
            <p className="pt-5 font-serif text-lg">
              Nothing here yet.{" "}
              <Link href="/split" className="text-ink/62 italic underline decoration-1 underline-offset-4 transition-colors duration-250 hover:text-ink">
                Drop a song.
              </Link>
            </p>
          ) : (
            jobs && (
              <ol>
                {jobs.map((job) => (
                  <JobRow key={job.id} job={job} jobs={jobs} selected={job === selected} onOpen={() => select(job.id)} onDelete={() => ask(job)} />
                ))}
              </ol>
            )
          )}
        </div>
      </aside>

      <div
        data-backdrop
        aria-hidden="true"
        className={cn("absolute inset-0 z-10 bg-bg/70 transition-opacity duration-250 ease-gentle motion-reduce:transition-none", !browsing && "pointer-events-none opacity-0")}
        onClick={uncover}
      />

      {/* The space at the top is for the button, so nothing scrolls under it. What scrolls away fades out there. */}
      <div className="min-w-0 flex-1 pt-14" inert={browsing}>
        <div ref={workspace} data-workspace className="scroll-quiet h-full overflow-y-auto mask-[linear-gradient(transparent,black_28px)] px-[clamp(22px,4vw,56px)] pt-7">
          <div className="@container mx-auto max-w-page">
            {selected ? (
              <Stems key={selected.id} job={selected} headingRef={songHeading} />
            ) : failed ? (
              <div className="border-t border-ink/40 pt-7">
                <ErrorText message={API_UNREACHABLE} />
              </div>
            ) : !jobs ? (
              <p className="label border-t border-ink/40 pt-7 text-ink/55">Loading…</p>
            ) : (
              finished.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-8 gap-y-5 border-t border-ink/40 pt-7">
                  <p className="font-serif text-[26px]">Choose a song.</p>
                  {!browsing && (
                    <Button variant="outline" size="md" onClick={browse}>
                      Open the library
                    </Button>
                  )}
                </div>
              )
            )}
          </div>
        </div>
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

type RowProps = { job: Job; jobs: Job[]; selected: boolean; onOpen: () => void; onDelete: () => void };

function JobRow({ job, jobs, selected, onOpen, onDelete }: RowProps) {
  const title = songTitle(job.originalName);
  const shortTitle = <span className="line-clamp-2 wrap-anywhere">{title}</span>;
  return (
    <li data-song={job.id} className="group/row grid gap-1 border-b border-ink/18 py-3.5 font-serif">
      {job.status === "done" ? (
        <button
          type="button"
          title={title}
          aria-current={selected || undefined}
          className="cursor-pointer text-left text-lg leading-snug transition-colors duration-250 hover:text-amber aria-[current=true]:text-amber motion-reduce:transition-none"
          onClick={onOpen}
        >
          {shortTitle}
        </button>
      ) : (
        <span title={title} className="text-lg leading-snug">
          {shortTitle}
        </span>
      )}
      <span className="flex min-h-6 items-center justify-between gap-3">
        <em className="text-[15px] text-ink/62">{songDetail(job)}</em>
        {(job.status === "done" || job.status === "failed") && <DeleteButton title={title} onClick={onDelete} />}
      </span>
      {job.status !== "done" && (
        <span className="grid min-w-0 gap-2.5 pt-1 wrap-anywhere">
          <span className={`label leading-relaxed ${job.status === "running" ? "text-ink" : "text-ink/62"}`}>{statusText(job, jobs)}</span>
          {job.status === "running" ? (
            <Hairline value={job.progress ?? 0} label={`Progress of ${title}`} />
          ) : (
            job.status === "failed" && <span className="text-[15px] leading-snug text-ink/62 italic">{job.error ?? "Something went wrong."}</span>
          )}
        </span>
      )}
    </li>
  );
}

/** Shown while its row has the mouse or the focus, and always where a finger can be used. The mouse fills it with the red of a mute button. */
function DeleteButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <Button
      variant="quiet"
      size="sm"
      aria-label={`Delete ${title}`}
      className="relative isolate -mr-2 px-2 py-1 transition-[color,opacity] before:absolute before:-inset-px before:-z-10 before:origin-bottom before:scale-y-0 before:bg-red before:transition-transform before:duration-250 before:ease-out group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:text-bg hover:before:scale-y-100 motion-reduce:transition-none motion-reduce:before:transition-none mouse-only:opacity-0"
      onClick={onClick}
    >
      Delete
    </Button>
  );
}
