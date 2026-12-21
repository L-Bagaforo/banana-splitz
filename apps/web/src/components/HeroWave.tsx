import { useEffect, useRef } from "react";

// Decoration only, not audio data: one 1px bar every 3px, mirrored around a
// hairline, mostly flat with a single tall burst.
function envelope(n: number): Float32Array {
  let seed = 7;
  const r = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / n;
    const burst = Math.exp(-(((x - 0.24) / 0.035) ** 2));
    const small = 0.12 * Math.exp(-(((x - 0.62) / 0.06) ** 2)) + 0.08 * Math.exp(-(((x - 0.81) / 0.03) ** 2));
    const v = 0.05 + burst * (0.6 + r() * 0.4) + small + r() * 0.04;
    out[i] = Math.max(0.02, Math.min(1, v * (0.55 + r() * 0.45)));
  }
  return out;
}

const ENV = envelope(900);

export function HeroWave() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const mid = Math.round(h / 2);
      ctx.fillStyle = "rgba(235, 227, 211, 0.22)";
      ctx.fillRect(0, mid, w, 1);
      ctx.fillStyle = "rgba(235, 227, 211, 0.75)";
      const bars = Math.floor(w / 3);
      for (let i = 0; i < bars; i++) {
        const v = ENV[Math.floor((i / bars) * ENV.length)] ?? 0;
        const bh = Math.max(1, v * h * 0.48);
        ctx.fillRect(i * 3, mid - bh, 1, bh * 2);
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="block h-full w-full" />;
}
