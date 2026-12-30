import { useEffect, useRef } from "react";
import { paintWave, reducedMotion, restHeight, STEP } from "@/lib/wave";

/** How far the mouse reaches, in px, and how quickly bars follow it, in ms. */
const REACH = 70;
const EASE = 140;

/** The wave of Home and the drop zone. Bars rise around the mouse, and all of them while `raised`. */
export function HeroWave({ raised = false }: { raised?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const isRaised = useRef(raised);
  const wake = useRef<() => void>(undefined);
  useEffect(() => {
    isRaised.current = raised;
    wake.current?.();
  }, [raised]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const still = reducedMotion();
    let lifts = new Float32Array(0);
    let mouse: number | null = null;
    let frame = 0;
    let last = 0;

    const draw = () => {
      const bars = Math.floor(canvas.clientWidth / STEP);
      if (lifts.length !== bars) lifts = new Float32Array(bars);
      // A lifted bar closes part of the gap to full height, so it never leaves the canvas.
      paintWave(canvas, (i, x) => {
        const rest = restHeight(x);
        return rest + (lifts[i] ?? 0) * (1 - rest);
      });
    };

    // Runs only while the wave is raised, the mouse is over it or bars are still settling.
    const tick = (now: number) => {
      const follow = 1 - Math.exp(-Math.min(50, now - last) / EASE);
      last = now;
      let highest = 0;
      for (let i = 0; i < lifts.length; i++) {
        // Uneven like a real song, with a slow swell that moves to the right.
        let target = isRaised.current ? (0.6 + 0.4 * Math.abs(Math.sin(i * 12.9898))) * (0.45 + 0.25 * Math.sin(i * 0.06 - now * 0.004)) : 0;
        if (mouse !== null) {
          const d = Math.abs(i * STEP - mouse);
          target = Math.max(target, Math.exp(-((d / REACH) ** 2)) * (0.4 + 0.14 * Math.sin(d * 0.09 - now * 0.005)));
        }
        const lift = lifts[i]! + (target - lifts[i]!) * follow;
        lifts[i] = lift;
        highest = Math.max(highest, lift);
      }
      const settled = !isRaised.current && mouse === null && highest < 0.002;
      if (settled) lifts.fill(0);
      draw();
      frame = settled ? 0 : requestAnimationFrame(tick);
    };

    const start = () => {
      if (frame || still.matches) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    wake.current = start;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || still.matches) return;
      mouse = e.offsetX;
      start();
    };
    const onLeave = () => {
      mouse = null;
    };
    const onMotionChange = () => {
      if (!still.matches) return;
      cancelAnimationFrame(frame);
      frame = 0;
      mouse = null;
      lifts.fill(0);
      draw();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    still.addEventListener("change", onMotionChange);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      still.removeEventListener("change", onMotionChange);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="block h-full w-full" />;
}
