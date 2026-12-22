import { STEM_LABELS, type Job } from "@banana/shared";
import { stemUrl } from "@/lib/api";
import { formatSpan, modelName, pad2, songTitle } from "@/lib/format";
import { StemPlayer } from "./StemPlayer";

export function Stems({ job }: { job: Job }) {
  const model = modelName(job.model);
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

      <ul className="border-t border-ink/40">
        {job.stems.map((stem, i) => (
          <li
            key={stem}
            className="grid grid-cols-[140px_minmax(0,1fr)_80px] items-center gap-7 border-b border-ink/18 py-4 max-sm:grid-cols-[minmax(0,1fr)_64px] max-sm:gap-3"
          >
            <span className="flex items-baseline gap-3.5">
              <span className="font-serif text-[15px] text-ink/55 italic">{pad2(i + 1)}</span>
              <span className="label tracking-[0.3em] text-ink">{STEM_LABELS[stem]}</span>
            </span>
            <span className="max-sm:order-3 max-sm:col-span-2">
              <StemPlayer src={stemUrl(job.id, stem, "mp3")} label={STEM_LABELS[stem]} />
            </span>
            <a
              href={stemUrl(job.id, stem, "wav")}
              download
              aria-label={`Download ${STEM_LABELS[stem]} as WAV`}
              title="Download WAV"
              className="group grid size-9 place-items-center justify-self-end text-ink/62 transition-colors duration-250 hover:text-ink focus-visible:text-ink"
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
        ))}
      </ul>
    </section>
  );
}
