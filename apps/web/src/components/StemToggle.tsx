import { useRef } from "react";
import { reducedMotion } from "@/lib/wave";

type Props = { letter: "M" | "S"; label: string; on: boolean; onToggle: () => void };

/** A square mute or solo button. */
export function StemToggle({ letter, label, on, onToggle }: Props) {
  const text = useRef<HTMLSpanElement>(null);
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      className="grid size-9 cursor-pointer place-items-center border border-ink/18 text-[11px] font-normal text-ink/62 transition-colors duration-150 hover:border-ink/40 hover:text-ink aria-pressed:border-amber aria-pressed:text-amber"
      onClick={() => {
        onToggle();
        if (!reducedMotion().matches) text.current?.animate({ transform: ["scale(1)", "scale(0.7)", "scale(1)"] }, { duration: 160, easing: "ease-out" });
      }}
    >
      <span ref={text} className="block">
        {letter}
      </span>
    </button>
  );
}
