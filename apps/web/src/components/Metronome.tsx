import type { Job } from "@banana/shared";
import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import type { Mixer } from "@/lib/mixer";
import { detectTimeSignature } from "@/lib/timeSignature";
import { useMixerValue } from "@/lib/useMixer";
import { cn } from "@/lib/utils";
import { wheelStepper } from "@/lib/wheelStep";
import { icon, quiet, StepButton } from "./StepButton";
import { FillToggle } from "./StemToggle";
import { TimeSignature } from "./TimeSignature";
import { VolumeSlider } from "./VolumeSlider";

/** The metronome button, with the time signature and the tempo of the song, which also sets its speed. On phones it has its own line, so opening the controls moves nothing. */
export function Metronome({ mixer, job }: { mixer: Mixer; job: Job }) {
  const beats = useMixerValue(mixer, (m) => m.beats);
  const detected = useMemo(() => beats && detectTimeSignature(beats), [beats]);
  const on = useMixerValue(mixer, (m) => m.metronome);
  const volume = useMixerValue(mixer, (m) => m.metronomeVolume);
  const canSetBpm = useMixerValue(mixer, (m) => m.canSetBpm);
  const speedFailed = useMixerValue(mixer, (m) => m.speedFailed);
  const [opened, setOpen] = useState(false);
  const open = opened && canSetBpm;
  const controls = useId();
  const field = useRef<HTMLInputElement>(null);
  const step = (by: number) => {
    // Leaving the field applies what is typed in it, which would undo a step made before that.
    field.current?.blur();
    mixer.setBpm(mixer.bpm + by);
  };
  return (
    <div className="ml-auto flex flex-wrap items-center justify-end max-sm:w-full">
      {beats && speedFailed && (
        <span role="status" className="label mr-2 text-ink/62">
          Can’t change speed. Reload to retry.
        </span>
      )}
      <button
        type="button"
        aria-label="Adjust the BPM"
        aria-expanded={open}
        aria-controls={controls}
        disabled={!canSetBpm}
        className={cn(quiet, "grid h-9 w-7 place-items-center")}
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true" className={cn(icon, "size-4 transition-transform duration-250 ease-out motion-reduce:transition-none", open && "rotate-180")}>
          <path d="M10 3 5 8l5 5" />
        </svg>
      </button>
      <div
        id={controls}
        inert={!open}
        className={cn("overflow-hidden transition-[width,opacity] duration-250 ease-out motion-reduce:transition-none", open ? "w-22" : "w-0 opacity-0")}
      >
        <div className="flex w-22 gap-2 pl-1">
          <StepButton label="Lower the BPM" onStep={() => step(-1)}>
            <path d="M3.5 8h9" />
          </StepButton>
          <StepButton label="Raise the BPM" onStep={() => step(1)}>
            <path d="M3.5 8h9M8 3.5v9" />
          </StepButton>
        </div>
      </div>
      {beats ? <Tempo mixer={mixer} field={field} /> : <span className="label mr-4 ml-2 text-ink/62">{beats === null && "No beat found"}</span>}
      {/* Phones have no room for it next to the open − and +. */}
      <TimeSignature job={job} detected={detected} className={cn("mr-3", open && "max-sm:hidden")} />
      {/* Makes room for the − and +, which are as wide, so opening them moves nothing. Phones have no room for it here, so there it has its own line. */}
      <span
        className={cn(
          "flex h-9 w-22 items-center overflow-hidden transition-[width,opacity,visibility] duration-250 ease-out motion-reduce:transition-none max-sm:order-last max-sm:mt-2 max-sm:w-full max-sm:gap-4",
          open && "sm:invisible sm:w-0 sm:opacity-0",
        )}
      >
        <span aria-hidden="true" className="label whitespace-nowrap text-ink/62 sm:hidden">
          Click volume
        </span>
        <VolumeSlider label="Metronome volume" volume={volume} disabled={!beats} className="w-19 max-sm:w-0 max-sm:flex-1" onChange={(v) => mixer.setMetronomeVolume(v)} />
      </span>
      <FillToggle label="Metronome" on={on} disabled={!beats} onToggle={() => mixer.toggleMetronome()}>
        <svg viewBox="0 0 16 16" aria-hidden="true" className={cn(icon, "size-4")}>
          <path d="M5.75 1.5h4.5l3 13H2.75zM3.6 10.75h8.8M8 10.75 12.75 3.5" />
        </svg>
      </FillToggle>
    </div>
  );
}

/** The speed and the BPM: scroll over the BPM, type in it, or use the up and down keys. Amber with a reset button once changed. */
function Tempo({ mixer, field }: { mixer: Mixer; field: RefObject<HTMLInputElement | null> }) {
  const bpm = useMixerValue(mixer, (m) => m.bpm);
  const changed = useMixerValue(mixer, (m) => m.customBpm !== null);
  const percent = useMixerValue(mixer, (m) => Math.round(m.rate * 100));
  const enabled = useMixerValue(mixer, (m) => m.canSetBpm);
  /** What is being typed, or null while the field isn't in use. */
  const [draft, setDraft] = useState<string | null>(null);
  const area = useRef<HTMLLabelElement>(null);
  const cancelled = useRef(false);

  const step = (by: number) => {
    mixer.setBpm((Number(draft) || mixer.bpm) + by);
    if (draft !== null) setDraft(String(mixer.bpm));
  };
  const latestStep = useRef(step);
  useEffect(() => {
    latestStep.current = step;
  });

  // React's onWheel is passive, so it couldn't keep the page from scrolling.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const stepOf = wheelStepper();
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.deltaY === 0) return; // Zooming, or scrolling sideways.
      e.preventDefault();
      const by = stepOf(e);
      if (by !== 0) latestStep.current(by);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <>
      <span className={cn("label ml-2 w-10 text-right tabular-nums transition-colors duration-250 motion-reduce:transition-none", changed ? "text-amber" : "text-ink/62")}>{percent}%</span>
      <label ref={area} className="label flex h-9 cursor-text items-center text-ink/62 transition-colors duration-250 hover:text-ink motion-reduce:transition-none">
        <input
          ref={field}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          role="spinbutton"
          aria-label="Song BPM"
          disabled={!enabled}
          aria-valuenow={bpm}
          aria-valuetext={`${bpm}, ${percent}% speed`}
          aria-valuemin={mixer.minBpm}
          aria-valuemax={mixer.maxBpm}
          value={draft ?? bpm}
          className={cn(
            "label h-6 w-10 border-b border-transparent text-right tabular-nums transition-colors duration-250 focus:border-ink/40 motion-reduce:transition-none",
            changed && "text-amber",
          )}
          onFocus={(e) => {
            cancelled.current = false;
            setDraft(String(mixer.bpm)); // Not `bpm`, which is still the old one right after a reset.
            e.currentTarget.select();
          }}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 3))}
          onBlur={() => {
            if (draft && !cancelled.current) mixer.setBpm(Number(draft));
            setDraft(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              step(e.key === "ArrowUp" ? 1 : -1);
            } else if (e.key === "Enter" || e.key === "Escape") {
              cancelled.current = e.key === "Escape";
              e.currentTarget.blur();
            }
          }}
        />
        <span className="ml-1">BPM</span>
      </label>
      {/* Keeps its place while hidden, so nothing moves under the pointer. */}
      <button
        type="button"
        aria-label={`Reset to the detected ${mixer.detectedBpm} BPM`}
        title={`Detected: ${mixer.detectedBpm}`}
        className={cn(quiet, "mr-1 grid h-9 w-6 place-items-center", !changed && "invisible")}
        onClick={(e) => {
          mixer.setBpm(null);
          // The button is gone now, so give the keyboard its place back.
          if (e.detail === 0) field.current?.focus();
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true" className={cn(icon, "size-3.5")}>
          <path d="M3 3v3.5h3.5M3.3 6.5A5.25 5.25 0 1 1 2.75 9" />
        </svg>
      </button>
    </>
  );
}
