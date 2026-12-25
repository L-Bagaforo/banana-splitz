import type { StemName } from "@banana/shared";
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { formatTime } from "@/lib/format";
import { keepInside } from "@/lib/loop";
import type { Mixer } from "@/lib/mixer";
import { useMixerValue } from "@/lib/useMixer";
import { paintWave, peakBetween } from "@/lib/wave";

const INK = "235, 227, 211";
const AMBER = "233, 182, 107";

/** How far the pointer moves, in px, before a click becomes a drag. */
const DRAG = 4;

/** A short loop is only a few px wide, so it can be grabbed this far from its middle, in px. */
const GRAB = 6;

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

/**
 * A stem's waveform. A click or the arrow keys move the whole song, not just this stem.
 * A drag makes the song repeat that part, until Escape or a click outside of it. A drag of that part moves it.
 */
export function Waveform({ mixer, stem, label }: { mixer: Mixer; stem: StemName; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ready = useMixerValue(mixer, (m) => m.status.kind === "ready");
  const seconds = useMixerValue(mixer, (m) => Math.floor(m.position));
  /** Where the pointer went down, and whether that was on the loop, until it is up again. */
  const press = useRef<{ x: number; onLoop: boolean; dragging: boolean } | null>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let drawn = -1;
    let drawnLoop = mixer.shownLoop;
    const draw = (force: boolean) => {
      const played = mixer.duration > 0 ? mixer.position / mixer.duration : 0;
      // The playhead moves a few pixels a second, so most frames have nothing new to draw.
      const at = Math.round(played * el.clientWidth);
      const loop = mixer.shownLoop;
      if (!force && at === drawn && loop === drawnLoop) return;
      drawn = at;
      drawnLoop = loop;
      const peaks = mixer.peaks.get(stem);
      paintWave(el, (_, x, next) => (peaks ? peakBetween(peaks, x, next) : 0), {
        played,
        bright: `rgba(${AMBER}, 0.95)`,
        dim: `rgba(${AMBER}, 0.38)`,
        playhead: `rgba(${INK}, 0.9)`,
        loop: loop ? { from: loop.start / mixer.duration, to: loop.end / mixer.duration, shade: `rgba(${AMBER}, 0.12)`, edge: `rgba(${AMBER}, 0.7)` } : undefined,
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
  }, [mixer, stem, ready]);

  const timeAt = (el: HTMLElement, x: number) => {
    const box = el.getBoundingClientRect();
    return ((x - box.left) / box.width) * mixer.duration;
  };
  const isOnLoop = (el: HTMLElement, x: number) => {
    const { loop } = mixer;
    if (!loop) return false;
    const reach = Math.max((loop.end - loop.start) / 2, timeAt(el, GRAB) - timeAt(el, 0));
    return Math.abs(timeAt(el, x) - (loop.start + loop.end) / 2) <= reach;
  };
  const cancel = () => {
    press.current = null;
    mixer.cancelSelection();
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const from = press.current;
    if (!from) {
      el.style.cursor = isOnLoop(el, e.clientX) ? "grab" : "";
      return;
    }
    from.dragging ||= Math.abs(e.clientX - from.x) >= DRAG;
    if (!from.dragging) return;
    const start = timeAt(el, from.x);
    const to = timeAt(el, e.clientX);
    if (from.onLoop) {
      el.style.cursor = "grabbing";
      mixer.dragLoop(to - start);
    } else mixer.selectLoop(start, to);
  };
  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    if (!press.current) return;
    onPointerMove(e);
    const { dragging } = press.current;
    press.current = null;
    if (dragging) mixer.applySelection();
    else mixer.seek(timeAt(e.currentTarget, e.clientX));
    e.currentTarget.style.cursor = isOnLoop(e.currentTarget, e.clientX) ? "grab" : "";
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (press.current) cancel();
      else mixer.clearLoop();
      return;
    }
    const step = KEYS[e.key];
    if (step === undefined || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const to = mixer.position + step;
    mixer.seek(mixer.loop ? keepInside(to, mixer.loop) : to);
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
        press.current = { x: e.clientX, onLoop: isOnLoop(e.currentTarget, e.clientX), dragging: false };
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={cancel}
    >
      <canvas ref={canvas} aria-hidden="true" className="block h-full w-full" />
    </div>
  );
}
