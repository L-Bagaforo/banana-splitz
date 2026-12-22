import { cn } from "@/lib/utils";

type Props = { letter: "M" | "S"; label: string; on: boolean; onToggle: () => void };

/** A square mute or solo button that fills from the bottom while on: red for mute, amber for solo. */
export function StemToggle({ letter, label, on, onToggle }: Props) {
  const mute = letter === "M";
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      className={cn(
        "relative isolate grid size-9 cursor-pointer place-items-center border text-[11px] font-normal transition-colors duration-250 motion-reduce:transition-none",
        "before:absolute before:inset-0 before:-z-10 before:origin-bottom before:transition-transform before:duration-250 before:ease-out motion-reduce:before:transition-none",
        mute ? "before:bg-red" : "before:bg-amber",
        on ? "text-bg before:scale-y-100" : "border-ink/18 text-ink/62 before:scale-y-0 hover:border-ink/40 hover:text-ink",
        on && (mute ? "border-red" : "border-amber"),
      )}
      onClick={onToggle}
    >
      {letter}
    </button>
  );
}
