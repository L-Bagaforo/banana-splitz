import type { Job } from "@banana/shared";
import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Arrow, Button } from "@/components/ui/button";
import { songTitle, statusText } from "@/lib/format";
import { resolveSplit, type SplitStage } from "@/lib/split";
import type { UploadState } from "@/lib/useUpload";
import { DropZone } from "./DropZone";
import { API_UNREACHABLE, ErrorText } from "./ErrorText";
import { Fade } from "./Fade";
import { Hairline } from "./Hairline";
import { LoadingWave } from "./LoadingWave";

type Props = {
  search: string;
  jobs: Job[] | undefined;
  jobsFailed: boolean;
  upload: UploadState;
  unseen: ReadonlySet<string>;
  onPick: (files: FileList | null) => void;
  /** Forget the finished or failed upload. */
  onDismiss: () => void;
  onSeen: (ids: string[]) => void;
};

export function Split({ search, jobs, jobsFailed, upload, unseen, onPick, onDismiss, onSeen }: Props) {
  const [, navigate] = useLocation();
  const { stage, goTo } = resolveSplit({ search, jobs, jobsFailed, upload, unseen });

  useEffect(() => {
    if (goTo) navigate(`/split?job=${goTo}`, { replace: true });
  }, [goTo, navigate]);

  const ended = stage.kind === "done" ? stage.job.id : stage.kind === "failed" ? stage.jobId : null;
  // `goTo` first: once seen, a song no longer matches /split without its id.
  useEffect(() => {
    if (ended && !goTo) onSeen([ended]);
  }, [ended, goTo, onSeen]);

  return (
    // In the middle of what the nav leaves of the window, as wide as the nav.
    <section className="flex min-h-[calc(100dvh-6rem)] flex-col justify-center px-[clamp(22px,4vw,56px)] py-10" aria-live="polite">
      <div className="mx-auto w-full max-w-page">
        <Fade id={stageId(stage)}>{content()}</Fade>
      </div>
    </section>
  );

  function content(): ReactNode {
    switch (stage.kind) {
      case "drop":
        return <DropZone nextSplit={(jobs?.length ?? 0) + 1} onPick={onPick} />;
      case "uploading":
        return (
          <Panel>
            <Uploading upload={stage.upload} />
          </Panel>
        );
      case "loading":
        return (
          <Panel>
            <LoadingWave onDone={onDismiss} />
          </Panel>
        );
      case "separating":
        return (
          <Panel>
            <Title>{songTitle(stage.job.originalName)}</Title>
            <span className="label text-ink/62" aria-live="off">
              {statusText(stage.job, jobs ?? [])}
            </span>
            <Hairline value={stage.job.progress ?? 0} label={`Progress of ${songTitle(stage.job.originalName)}`} />
            <SplitAnother onClick={onDismiss} />
          </Panel>
        );
      case "done":
        return (
          <Panel>
            <Title>Your six stems are ready</Title>
            <span className="font-serif text-[22px] break-words text-ink/62 italic">{songTitle(stage.job.originalName)}</span>
            <Button variant="outline" size="lg" className="mt-4 self-start" asChild>
              <Link href={`/library?job=${stage.job.id}`}>
                Open in library <Arrow />
              </Link>
            </Button>
            <SplitAnother onClick={onDismiss} />
          </Panel>
        );
      case "failed":
        return (
          <Panel>
            <ErrorText message={stage.message} />
            <Button variant="outline" size="md" className="mt-4 self-start" asChild>
              <Link href="/split?new" onClick={onDismiss}>
                Try another song <Arrow />
              </Link>
            </Button>
          </Panel>
        );
      case "offline":
        return (
          <Panel>
            <ErrorText message={API_UNREACHABLE} />
          </Panel>
        );
      case "pending":
        return (
          <Panel>
            <p className="label text-ink/55">Loading…</p>
          </Panel>
        );
    }
  }
}

/** Fade between stages and between songs, but not on every progress update. */
function stageId(stage: SplitStage): string {
  return "job" in stage ? `${stage.kind} ${stage.job.id}` : stage.kind;
}

/** Every stage is as tall as the drop zone, so the page doesn't jump. */
function Panel({ children }: { children: ReactNode }) {
  return <div className="flex min-h-95 flex-col justify-center gap-6">{children}</div>;
}

function Title({ children }: { children: ReactNode }) {
  return <h1 className="font-serif text-[clamp(36px,4vw,54px)] leading-tight break-words">{children}</h1>;
}

function SplitAnother({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="quiet" size="sm" className="self-start" asChild>
      <Link href="/split?new" onClick={onClick}>
        Split another song
      </Link>
    </Button>
  );
}

function Uploading({ upload }: { upload: Extract<UploadState, { kind: "uploading" | "checking" }> }) {
  const sending = upload.kind === "uploading";
  return (
    <div className="flex flex-col gap-4.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <span className="min-w-0 font-serif text-[22px] break-words">
          {songTitle(upload.name)}{" "}
          <em className="text-ink/62">{sending ? "— on its way" : "— listening to the file, making sure it’s a song"}</em>
        </span>
        {sending && (
          <span className="font-serif text-lg tabular-nums" aria-live="off">
            {Math.round(upload.loaded / 1024 / 1024)} <span className="text-ink/55">/ {Math.max(1, Math.round(upload.total / 1024 / 1024))} MB</span>
          </span>
        )}
      </div>
      <Hairline value={sending ? upload.loaded / Math.max(1, upload.total) : 1} label="Upload" />
    </div>
  );
}
