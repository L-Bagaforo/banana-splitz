import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Classes for the small buttons of the play bar, and for the icons in them. */
export const quiet = "cursor-pointer text-ink/62 transition-colors duration-250 hover:text-ink disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none";
export const icon = "fill-none stroke-current stroke-[1.25]";

/** How long a button is held before it repeats, and how often it then does, in ms. */
const HOLD = 400;
const REPEAT = 60;

/** A square button that steps once per click, and keeps stepping while held. */
export function StepButton({ label, onStep, children }: { label: string; onStep: () => void; children: ReactNode }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const repeat = () => {
    onStep();
    timer.current = setTimeout(repeat, REPEAT);
  };
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(quiet, "grid size-9 shrink-0 touch-none place-items-center border border-ink/18 select-none hover:border-ink/40 focus-visible:-outline-offset-1")}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // Keeps the release coming here, even when the pointer has left the button.
        e.currentTarget.setPointerCapture(e.pointerId);
        stop();
        onStep();
        timer.current = setTimeout(repeat, HOLD);
      }}
      onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
      // The pointer has already stepped; detail is 0 for a click from the keyboard or a screen reader.
      onClick={(e) => e.detail === 0 && onStep()}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true" className={cn(icon, "size-4")}>
        {children}
      </svg>
    </button>
  );
}
