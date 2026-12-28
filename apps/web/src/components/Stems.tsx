import { STEM_LABELS, type Job, type StemName } from "@banana/shared";
import { useEffect, useRef, useState, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { stemUrl } from "@/lib/api";
import { formatSpan, formatTime, modelName, songTitle } from "@/lib/format";
import type { Mixer } from "@/lib/mixer";
import { useMixer, useMixerValue } from "@/lib/useMixer";
import { cn } from "@/lib/utils";
import { ErrorText } from "./ErrorText";
import { LoopControls } from "./LoopControls";
import { Metronome } from "./Metronome";
import { StemToggle } from "./StemToggle";
import { VolumeSlider } from "./VolumeSlider";
import { Waveform } from "./Waveform";

/** The song's title, play bar and stems. Give it the job's id as its key, so nothing carries over to another song. */
export function Stems({ job, headingRef }: { job: Job; headingRef?: Ref<HTMLHeadingElement> }) {
  const model = modelName(job.model);
  const mixer = useMixer(job.id, job.stems);
  useEffect(() => mixer?.setTimeSignature(job.timeSignature), [mixer, job.timeSignature]);
  return (
    <section aria-label={`Stems of ${songTitle(job.originalName)}`} className="pb-24">
      <div className="mb-8 flex flex-wrap items-end gap-x-8 gap-y-4">
        <h2 ref={headingRef} tabIndex={-1} className="min-w-0 wrap-anywhere font-serif text-[clamp(32px,4vw,54px)] leading-none font-normal">
          {songTitle(job.originalName)}
        </h2>
        <div className="label ml-auto grid gap-2 text-right text-ink/62 max-sm:ml-0 max-sm:text-left">
          {model && <span>{model} · 44.1 kHz</span>}
          {job.processingSec !== null && <span>Separated in {formatSpan(job.processingSec)}</span>}
        </div>
      </div>

      {mixer && (
        <>
          <Transport mixer={mixer} job={job} />
          <ul>
            {job.stems.map((stem) => (
              <StemRow key={stem} mixer={mixer} jobId={job.id} stem={stem} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** The one play button and time display, or the loading or error state in their place. */
function Transport({ mixer, job }: { mixer: Mixer; job: Job }) {
  const status = useMixerValue(mixer, (m) => m.status);
  const playing = useMixerValue(mixer, (m) => m.playing);
  const seconds = useMixerValue(mixer, (m) => Math.floor(m.position));

  return (
    <div className="flex min-h-20 flex-wrap items-center gap-x-6 gap-y-4 border-y border-t-ink/40 border-b-ink/18 py-4.5">
      {status.kind === "failed" ? (
        <>
          <ErrorText message={status.message} />
          <Button variant="outline" size="md" className="ml-auto max-sm:ml-0" onClick={() => void mixer.load()}>
            Try again
          </Button>
        </>
      ) : (
        <>
          <Button variant="round" size="icon" className="shrink-0" disabled={status.kind !== "ready"} onClick={() => mixer.toggle()} aria-label={playing ? "Pause" : "Play"}>
            <PlayIcon playing={playing} />
          </Button>
          {status.kind === "loading" ? (
            <span role="status" className="label text-ink/62">
              Loading stems · {status.loaded} of {mixer.stems.length}
            </span>
          ) : (
            <span className="font-serif text-xl tabular-nums">
              {formatTime(seconds)} <span className="text-ink/55">/ {formatTime(mixer.duration)}</span>
            </span>
          )}
          {status.kind === "ready" && <LoopControls mixer={mixer} />}
          <Metronome mixer={mixer} job={job} />
        </>
      )}
    </div>
  );
}

/** Two shapes that together make the triangle, and apart the two pause bars. They overlap a little to hide the seam. */
function PlayIcon({ playing }: { playing: boolean }) {
  const half = "absolute inset-0 bg-current transition-[clip-path] duration-280 ease-in-out motion-reduce:transition-none";
  return (
    <span aria-hidden="true" className="relative size-3">
      <span className={half} style={{ clipPath: shape(playing ? "2 1, 5 1, 5 11, 2 11" : "2 1, 7 3.78, 7 8.22, 2 11") }} />
      <span className={half} style={{ clipPath: shape(playing ? "7 1, 10 1, 10 11, 7 11" : "6.5 3.5, 11 6, 11 6, 6.5 8.5") }} />
    </span>
  );
}

/** Points on a 12 × 12 grid, as a CSS polygon. Both states need the same number of points to blend. */
function shape(points: string): string {
  return `polygon(${points.replace(/[\d.]+/g, (n) => `${(Number(n) / 12) * 100}%`)})`;
}

function StemRow({ mixer, jobId, stem }: { mixer: Mixer; jobId: string; stem: StemName }) {
  const label = STEM_LABELS[stem];
  const muted = useMixerValue(mixer, (m) => m.muted.has(stem));
  const soloed = useMixerValue(mixer, (m) => m.soloed.has(stem));
  const audible = useMixerValue(mixer, (m) => m.isAudible(stem));
  const volume = useMixerValue(mixer, (m) => m.volumeOf(stem));
  return (
    <li className="grid grid-cols-[200px_minmax(0,1fr)_auto] items-center gap-7 border-b border-ink/18 py-4 max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-3">
      <span className="grid gap-2.5">
        <span className={`label tracking-[0.3em] text-ink ${audible ? "" : "opacity-50"}`}>{label}</span>
        <span className="flex items-center gap-2">
          <StemToggle letter="M" label={`Mute ${label}`} on={muted} onToggle={() => mixer.toggleMute(stem)} />
          <StemToggle letter="S" label={`Solo ${label}`} on={soloed} onToggle={() => mixer.toggleSolo(stem)} />
          <VolumeSlider label={`${label} volume`} volume={volume} className="ml-2 w-0 flex-1" onChange={(v) => mixer.setVolume(stem, v)} />
        </span>
      </span>
      <span className={`flex max-sm:order-last max-sm:col-span-2 ${audible ? "" : "opacity-25"}`}>
        <Waveform mixer={mixer} stem={stem} label={label} />
      </span>
      <DownloadButton href={stemUrl(jobId, stem, "wav")} label={label} />
    </li>
  );
}

/** How long the check mark stays after a click, in ms. */
const CONFIRM = 1400;

/** Downloads a stem's WAV. A click swaps the arrow for a check mark for a moment. */
function DownloadButton({ href, label }: { href: string; label: string }) {
  const [clicked, setClicked] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const icon = "col-start-1 row-start-1 size-4 fill-none stroke-current stroke-[2.5] transition-[translate,scale,opacity] duration-250 ease-out motion-reduce:transition-none";
  return (
    <a
      href={href}
      download
      aria-label={`Download ${label} as WAV`}
      title="Download WAV"
      className="group grid size-9 place-content-center text-ink/62 transition-colors duration-250 hover:text-ink focus-visible:text-ink"
      onClick={() => {
        setClicked(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setClicked(false), CONFIRM);
      }}
    >
      <svg
        viewBox="0 0 16 16"
        aria-hidden="true"
        className={cn(icon, clicked ? "translate-y-2 opacity-0" : "motion-safe:group-hover:translate-y-0.5 motion-safe:group-focus-visible:translate-y-0.5")}
      >
        <path d="M8 1.5v12M2.5 8.5 8 14l5.5-5.5" />
      </svg>
      <svg viewBox="0 0 16 16" aria-hidden="true" className={cn(icon, "text-amber", clicked ? "scale-100" : "scale-0 opacity-0")}>
        <path d="M2 8.5 6.5 13 14 4" />
      </svg>
    </a>
  );
}
