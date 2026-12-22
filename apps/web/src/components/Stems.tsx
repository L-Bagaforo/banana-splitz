import { STEM_LABELS, type Job, type StemName } from "@banana/shared";
import { Button } from "@/components/ui/button";
import { stemUrl } from "@/lib/api";
import { formatSpan, formatTime, modelName, pad2, songTitle } from "@/lib/format";
import type { Mixer } from "@/lib/mixer";
import { useMixer, useMixerValue } from "@/lib/useMixer";
import { ErrorText } from "./ErrorText";

export function Stems({ job }: { job: Job }) {
  const model = modelName(job.model);
  const mixer = useMixer(job.id, job.stems);
  return (
    <section aria-label={`Stems of ${songTitle(job.originalName)}`} className="pt-10 pb-16">
      <div className="mb-8 flex flex-wrap items-end gap-x-8 gap-y-4">
        <h3 className="font-serif text-[clamp(32px,4vw,54px)] leading-none font-normal">
          {songTitle(job.originalName)} <em className="text-ink/62">— six stems</em>
        </h3>
        <div className="label ml-auto grid gap-2 text-right text-ink/62 max-sm:ml-0 max-sm:text-left">
          {model && <span>{model} · 44.1 kHz</span>}
          {job.processingSec !== null && <span>Separated in {formatSpan(job.processingSec)}</span>}
        </div>
      </div>

      {mixer && (
        <>
          <Transport mixer={mixer} />
          <ul>
            {job.stems.map((stem, i) => (
              <StemRow key={stem} mixer={mixer} jobId={job.id} stem={stem} number={i + 1} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** The one play button and time display, or the loading or error state in their place. */
function Transport({ mixer }: { mixer: Mixer }) {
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
            <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 fill-current">
              {playing ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2 1l9 5-9 5z" />}
            </svg>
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
        </>
      )}
    </div>
  );
}

function StemRow({ mixer, jobId, stem, number }: { mixer: Mixer; jobId: string; stem: StemName; number: number }) {
  const label = STEM_LABELS[stem];
  return (
    <li className="grid grid-cols-[140px_minmax(0,1fr)_auto] items-center gap-7 border-b border-ink/18 py-4 max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-3">
      <span className="flex items-baseline gap-3.5">
        <span className="font-serif text-[15px] text-ink/55 italic">{pad2(number)}</span>
        <span className="label tracking-[0.3em] text-ink">{label}</span>
      </span>
      <span className="flex max-sm:order-last max-sm:col-span-2">
        <SeekBar mixer={mixer} label={label} />
      </span>
      <a
        href={stemUrl(jobId, stem, "wav")}
        download
        aria-label={`Download ${label} as WAV`}
        title="Download WAV"
        className="group grid size-9 place-items-center text-ink/62 transition-colors duration-250 hover:text-ink focus-visible:text-ink"
      >
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          className="size-4 fill-none stroke-current stroke-[2.5] transition-transform duration-250 motion-safe:group-hover:translate-y-0.5 motion-safe:group-focus-visible:translate-y-0.5"
        >
          <path d="M8 1.5v12M2.5 8.5 8 14l5.5-5.5" />
        </svg>
      </a>
    </li>
  );
}

function SeekBar({ mixer, label }: { mixer: Mixer; label: string }) {
  const ready = useMixerValue(mixer, (m) => m.status.kind === "ready");
  const time = useMixerValue(mixer, (m) => Math.round(m.position * 10) / 10);
  return (
    <input
      type="range"
      className="seek min-w-0 flex-1"
      min={0}
      max={mixer.duration}
      step={0.1}
      value={time}
      disabled={!ready}
      aria-label={`Seek, ${label}`}
      aria-valuetext={`${formatTime(time)} of ${formatTime(mixer.duration)}`}
      style={{ ["--played" as string]: `${ready ? (time / mixer.duration) * 100 : 0}%` }}
      onChange={(e) => mixer.seek(Number(e.currentTarget.value))}
    />
  );
}
