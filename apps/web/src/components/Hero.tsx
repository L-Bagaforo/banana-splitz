import { ALLOWED_EXTENSIONS, MAX_DURATION_SEC, MAX_UPLOAD_BYTES } from "@banana/shared";
import { useRef } from "react";
import { Arrow, Button } from "@/components/ui/button";
import { pad2, songTitle, splitMessage } from "@/lib/format";
import type { UploadState } from "@/lib/useUpload";
import { HeroWave } from "./HeroWave";

type Props = {
  upload: UploadState;
  dragging: boolean;
  nextSplit: number;
  onPick: (files: FileList | null) => void;
};

const ACCEPT = ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(",");
const LIMITS = `${ALLOWED_EXTENSIONS.join(" · ")} — ${MAX_UPLOAD_BYTES / 1024 / 1024} MB, ${MAX_DURATION_SEC / 60} min`;

export function Hero({ upload, dragging, nextSplit, onPick }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const choose = () => input.current?.click();
  const busy = upload.kind === "uploading" || upload.kind === "checking";

  return (
    <section
      id="split"
      className="relative flex min-h-[min(860px,100vh)] flex-col overflow-hidden px-[clamp(22px,4vw,56px)] pb-12"
    >
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          onPick(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />

      <div className="mt-10 flex flex-1 flex-wrap items-center gap-x-14 gap-y-5">
        <h1 className="font-serif text-[clamp(72px,13.5vw,200px)] leading-[0.85] font-medium tracking-[-0.02em] uppercase">
          Banana
          <br />
          Splitz
        </h1>
        <p className="mt-[8vh] font-serif text-[clamp(22px,2.3vw,34px)] leading-[1.2] max-sm:mt-0">
          One song.
          <br />
          <em className="text-ink/62">Six voices.</em>
        </p>
      </div>

      <div className="mt-8 mb-10 h-24">
        <HeroWave />
      </div>

      <div className="min-h-30 border-y border-transparent" aria-live="polite">
        {dragging ? (
          <div className="flex min-h-30 flex-wrap items-center justify-between gap-6 border border-ink bg-ink/3 px-7 py-4">
            <span className="font-serif text-3xl">
              Let go <em className="text-ink/62">to split it.</em>
            </span>
            <span className="label text-ink/62">One song at a time</span>
          </div>
        ) : upload.kind === "uploading" || upload.kind === "checking" ? (
          <div className="flex min-h-30 flex-col justify-center gap-4.5">
            <div className="flex flex-wrap items-baseline justify-between gap-6">
              <span className="font-serif text-[22px]">
                {songTitle(upload.name)}{" "}
                <em className="text-ink/62">
                  {upload.kind === "uploading" ? "— on its way" : "— listening to the file, making sure it’s a song"}
                </em>
              </span>
              {upload.kind === "uploading" && (
                <span className="font-serif text-lg tabular-nums">
                  {Math.round(upload.loaded / 1024 / 1024)} <span className="text-ink/55">/ {Math.max(1, Math.round(upload.total / 1024 / 1024))} MB</span>
                </span>
              )}
            </div>
            <Hairline value={upload.kind === "uploading" ? upload.loaded / Math.max(1, upload.total) : 1} label="Upload" />
          </div>
        ) : upload.kind === "error" ? (
          <div className="flex min-h-30 flex-wrap items-center justify-between gap-6 border-t border-ink/40">
            <ErrorText message={upload.message} />
            <Button variant="outline" size="md" onClick={choose}>
              Another <Arrow />
            </Button>
          </div>
        ) : (
          <div className="flex min-h-30 flex-wrap items-center gap-x-7 gap-y-5">
            <span className="font-serif text-[22px] whitespace-nowrap">
              Split <em>{pad2(nextSplit)}</em>
            </span>
            <span aria-hidden="true" className="h-px min-w-20 flex-1 bg-ink/18" />
            <span className="label text-ink/55">{LIMITS}</span>
            <Button variant="outline" size="lg" onClick={choose} disabled={busy}>
              Drop a song <Arrow />
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function ErrorText({ message }: { message: string }) {
  const [first, rest] = splitMessage(message);
  return (
    <p role="alert" className="max-w-[60ch] font-serif text-[26px] leading-tight">
      {first} {rest && <em className="text-ink/62">{rest}</em>}
    </p>
  );
}

export function Hairline({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <span role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="relative block h-px bg-ink/18">
      <span className="absolute top-[-1px] left-0 h-[3px] bg-ink transition-[width] duration-300" style={{ width: `${pct}%` }} />
    </span>
  );
}
