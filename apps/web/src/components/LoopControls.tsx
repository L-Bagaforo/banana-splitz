import { useRef } from "react";
import { formatTenths } from "@/lib/format";
import type { LoopEdge } from "@/lib/loop";
import type { Mixer } from "@/lib/mixer";
import { useMixerValue } from "@/lib/useMixer";
import { cn } from "@/lib/utils";
import { icon, quiet, StepButton } from "./StepButton";

/** The ends and the length of the loop, with buttons to move them, or how to make one. Without room for it next to the rest, it has its own line, so a loop moves nothing. */
export function LoopControls({ mixer }: { mixer: Mixer }) {
  const loop = useMixerValue(mixer, (m) => m.shownLoop);
  const beats = useMixerValue(mixer, (m) => m.loopBeats);
  const group = useRef<HTMLDivElement>(null);
  return (
    <div ref={group} role="group" aria-label="Loop" tabIndex={-1} className="flex min-h-9 items-center gap-4 @max-[1085px]:order-last @max-[1085px]:w-full max-sm:min-h-20 max-sm:flex-wrap max-sm:gap-2">
      {loop ? (
        <>
          <Edge mixer={mixer} edge="start" seconds={loop.start} />
          <Edge mixer={mixer} edge="end" seconds={loop.end} />
          <span className="flex items-center">
            <StepButton label="Move the loop earlier" onStep={() => mixer.shiftLoop(-1)}>
              <path d="M10 3 5 8l5 5" />
            </StepButton>
            {/* A fixed width, so the buttons stay under the pointer. */}
            <span className="label min-w-24 text-center whitespace-nowrap text-amber tabular-nums">
              {beats > 0 ? `${beats} beat${beats === 1 ? "" : "s"}` : `${(loop.end - loop.start).toFixed(1)} s`}
            </span>
            <StepButton label="Move the loop later" onStep={() => mixer.shiftLoop(1)}>
              <path d="m6 3 5 5-5 5" />
            </StepButton>
          </span>
          <button
            type="button"
            aria-label="Remove the loop"
            title="Remove the loop"
            className={cn(quiet, "-ml-2 grid h-9 w-7 place-items-center")}
            onClick={(e) => {
              mixer.clearLoop();
              // The button is gone now, so the keyboard goes on from here.
              if (e.detail === 0) group.current?.focus();
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" className={cn(icon, "size-4")}>
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </>
      ) : (
        <span className="label text-ink/55">Drag a wave to loop</span>
      )}
    </div>
  );
}

/** The time of one end, between the buttons that move it by a beat. */
function Edge({ mixer, edge, seconds }: { mixer: Mixer; edge: LoopEdge; seconds: number }) {
  const name = edge === "start" ? "Start" : "End";
  return (
    <span className="flex items-center">
      <StepButton label={`${name} the loop earlier`} onStep={() => mixer.moveLoop(edge, -1)}>
        <path d="M3.5 8h9" />
      </StepButton>
      <span className="w-16 text-center font-serif text-base tabular-nums">{formatTenths(seconds)}</span>
      <StepButton label={`${name} the loop later`} onStep={() => mixer.moveLoop(edge, 1)}>
        <path d="M3.5 8h9M8 3.5v9" />
      </StepButton>
    </span>
  );
}
