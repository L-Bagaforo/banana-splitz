import { useEffect, useRef } from "react";
import { paintWave, reducedMotion, restHeight } from "@/lib/wave";

const DURATION = 1000;

/** One burst travels across the wave, then `onDone` is called. With reduced motion the wave stays still. */
export function LoadingWave({ onDone }: { onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const at = -0.2 + 1.4 * ((now - started) / DURATION);
      paintWave(canvas, (i, x) => {
        const uneven = 0.6 + 0.4 * Math.abs(Math.sin(i * 12.9898));
        return 0.04 + 0.85 * uneven * Math.exp(-(((x - at) / 0.09) ** 2));
      });
      frame = requestAnimationFrame(tick);
    };
    if (reducedMotion().matches) paintWave(canvas, (_, x) => restHeight(x));
    else tick(started);
    const timer = setTimeout(onDone, DURATION);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [onDone]);

  return <canvas ref={ref} aria-hidden="true" className="block h-24 w-full" />;
}
