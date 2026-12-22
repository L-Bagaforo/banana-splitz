/** Distance between bars, in px. Each bar is 1px wide. */
export const STEP = 3;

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

/** Height (0..1) of the bar at `x` (0..1) when nothing moves. */
export const restHeight = (x: number): number => ENV[Math.floor(x * ENV.length)] ?? 0;

/** Draw the whole wave. `height` gets the bar's index and its place from 0 to 1, and returns 0..1. */
export function paintWave(canvas: HTMLCanvasElement, height: (bar: number, x: number) => number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const mid = Math.round(h / 2);
  ctx.fillStyle = "rgba(235, 227, 211, 0.22)";
  ctx.fillRect(0, mid, w, 1);
  ctx.fillStyle = "rgba(235, 227, 211, 0.75)";
  const bars = Math.floor(w / STEP);
  for (let i = 0; i < bars; i++) {
    const bh = Math.max(1, height(i, i / bars) * h * 0.48);
    ctx.fillRect(i * STEP, mid - bh, 1, bh * 2);
  }
}

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)");
