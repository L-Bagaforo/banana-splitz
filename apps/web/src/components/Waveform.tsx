import type { StemName } from "@banana/shared";
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { formatTime } from "@/lib/format";
import type { Mixer } from "@/lib/mixer";
import { useMixerValue } from "@/lib/useMixer";
import { paintWave, peakBetween } from "@/lib/wave";

const INK = "235, 227, 211";
const AMBER = "233, 182, 107";

/** How far each key moves, in seconds. */
const KEYS: Record<string, number> = {
  ArrowRight: 5,
  ArrowUp: 5,
  ArrowLeft: -5,
  ArrowDown: -5,
  PageUp: 30,
  PageDown: -30,
  Home: -Infinity,
  End: Infinity,
};

/** A stem's waveform. Clicking, dragging or the arrow keys move the whole song, not just this stem. */
export function Waveform({ mixer, stem, label }: { mixer: Mixer; stem: StemName; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ready = useMixerValue(mixer, (m) => m.status.kind === "ready");
  const soloed = useMixerValue(mixer, (m) => m.soloed.has(stem));
  const seconds = useMixerValue(mixer, (m) => Math.floor(m.position));

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const color = soloed ? AMBER : INK;
    let drawn = -1;
    const draw = (force: boolean) => {
      const played = mixer.duration > 0 ? mixer.position / mixer.duration : 0;
      // The playhead moves a few pixels a second, so most frames have nothing new to draw.
      const at = Math.round(played * el.clientWidth);
      if (!force && at === drawn) return;
      drawn = at;
      const peaks = mixer.peaks.get(stem);
      paintWave(el, (_, x, next) => (peaks ? peakBetween(peaks, x, next) : 0), {
        played,
        bright: `rgba(${color}, 0.95)`,
        dim: `rgba(${color}, 0.38)`,
        playhead: `rgba(${INK}, 0.9)`,
      });
    };
    draw(true);
    const unsubscribe = mixer.subscribe(() => draw(false));
    const ro = new ResizeObserver(() => draw(true));
    ro.observe(el);
    return () => {
      unsubscribe();
      ro.disconnect();
    };
  }, [mixer, stem, ready, soloed]);

  const timeAt = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return ((e.clientX - box.left) / box.width) * mixer.duration;
  };
  const dragging = (e: PointerEvent<HTMLElement>) => e.currentTarget.hasPointerCapture(e.pointerId);

  const onKeyDown = (e: KeyboardEvent) => {
    const step = KEYS[e.key];
    if (step === undefined || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    mixer.seek(mixer.position + step);
  };

  return (
    <div
      role="slider"
      tabIndex={ready ? 0 : -1}
      aria-label={`Seek, ${label}`}
      aria-disabled={!ready}
      aria-valuemin={0}
      aria-valuemax={Math.floor(mixer.duration)}
      aria-valuenow={seconds}
      aria-valuetext={`${formatTime(seconds)} of ${formatTime(mixer.duration)}`}
      className="h-12.5 min-w-0 flex-1 cursor-pointer touch-pan-y aria-disabled:cursor-default"
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (!ready || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        mixer.scrub(timeAt(e));
      }}
      onPointerMove={(e) => dragging(e) && mixer.scrub(timeAt(e))}
      onPointerUp={(e) => dragging(e) && mixer.seek(timeAt(e))}
      onPointerCancel={() => mixer.scrub(null)}
    >
      <canvas ref={canvas} aria-hidden="true" className="block h-full w-full" />
    </div>
  );
}
