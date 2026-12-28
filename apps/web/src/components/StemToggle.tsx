import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type StemToggleProps = { letter: "M" | "S"; label: string; on: boolean; onToggle: () => void };

/** A mute or solo button: red for mute, amber for solo. */
export function StemToggle({ letter, ...props }: StemToggleProps) {
  return (
    <FillToggle red={letter === "M"} {...props}>
      {letter}
    </FillToggle>
  );
}

type FillToggleProps = { label: string; on: boolean; red?: boolean; disabled?: boolean; onToggle: () => void; children: ReactNode };

/** A square button that fills from the bottom while on, in amber unless `red`. */
export function FillToggle({ label, on, red = false, disabled = false, onToggle, children }: FillToggleProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      className={cn(
        "relative isolate grid size-9 cursor-pointer place-items-center border text-[11px] font-normal transition-colors duration-250 disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none",
        "before:absolute before:inset-0 before:-z-10 before:origin-bottom before:transition-transform before:duration-250 before:ease-out motion-reduce:before:transition-none",
        red ? "before:bg-red" : "before:bg-amber",
        on ? "text-bg before:scale-y-100" : "border-ink/18 text-ink/62 before:scale-y-0 hover:border-ink/40 hover:text-ink",
        on && (red ? "border-red" : "border-amber"),
      )}
      onClick={onToggle}
    >
      {children}
    </button>
  );
}
