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

/**
 * Colors for a wave with a playhead at `played` (0..1): bars up to it are bright, the rest dim.
 * A `loop` (both 0..1) is shaded, with a line at each end, and the bars outside of it fade.
 */
export type Playback = { played: number; bright: string; dim: string; playhead: string; loop?: { from: number; to: number; shade: string; edge: string } | undefined };

/** How much of a bar's color is left outside the loop. */
const OUTSIDE = 0.4;

/**
 * Draw the whole wave. `height` gets the bar's index and the stretch it covers,
 * from `x` to `next` (both 0..1), and returns 0..1.
 */
export function paintWave(canvas: HTMLCanvasElement, height: (bar: number, x: number, next: number) => number, playback?: Playback) {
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
  const loop = playback?.loop;
  if (loop) {
    const left = Math.round(loop.from * w);
    const right = Math.max(left + 1, Math.round(loop.to * w));
    ctx.fillStyle = loop.shade;
    ctx.fillRect(left, 0, right - left, h);
    ctx.fillStyle = loop.edge;
    ctx.fillRect(left, 0, 1, h);
    ctx.fillRect(right - 1, 0, 1, h);
  }
  const mid = Math.round(h / 2);
  ctx.fillStyle = "rgba(235, 227, 211, 0.22)";
  ctx.fillRect(0, mid, w, 1);
  ctx.fillStyle = "rgba(235, 227, 211, 0.75)";
  const bars = Math.floor(w / STEP);
  for (let i = 0; i < bars; i++) {
    const x = i / bars;
    const bh = Math.max(1, height(i, x, (i + 1) / bars) * h * 0.48);
    if (playback) ctx.fillStyle = x < playback.played ? playback.bright : playback.dim;
    if (loop) ctx.globalAlpha = x >= loop.from && x < loop.to ? 1 : OUTSIDE;
    ctx.fillRect(i * STEP, mid - bh, 1, bh * 2);
  }
  ctx.globalAlpha = 1;
  if (playback) {
    ctx.fillStyle = playback.playhead;
    ctx.fillRect(Math.min(w - 1, Math.round(playback.played * w)), 0, 1, h);
  }
}

/** The part of an AudioBuffer that `readPeaks` needs. */
export type Audio = Pick<AudioBuffer, "length" | "sampleRate" | "numberOfChannels" | "getChannelData">;

/** Loudest sample (0..1) in each of `count` equal slices of `duration` seconds. */
export function readPeaks(audio: Audio, duration: number, count = 1200): Float32Array {
  const peaks = new Float32Array(count);
  const slice = (duration * audio.sampleRate) / count;
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c);
    for (let i = 0; i < count; i++) {
      const end = Math.min(audio.length, Math.floor((i + 1) * slice));
      let peak = peaks[i]!;
      // Every 4th sample is plenty for a bar a few pixels tall, and four times as fast.
      for (let s = Math.floor(i * slice); s < end; s += 4) {
        const v = Math.abs(data[s]!);
        if (v > peak) peak = v;
      }
      peaks[i] = peak;
    }
  }
  return peaks;
}

/** Scales all stems by the same amount, so the loudest fills its row and quiet stems still look quiet. */
export function normalize(stems: Iterable<Float32Array>): void {
  const all = [...stems];
  const loudest = Math.max(...all.map((peaks) => peaks.reduce((a, b) => Math.max(a, b), 0)));
  if (loudest === 0) return;
  for (const peaks of all) for (let i = 0; i < peaks.length; i++) peaks[i] = peaks[i]! / loudest;
}

/** The highest peak between two places in the song (0..1). */
export function peakBetween(peaks: Float32Array, from: number, to: number): number {
  const start = Math.floor(from * peaks.length);
  const end = Math.max(start + 1, Math.floor(to * peaks.length));
  let highest = 0;
  for (let i = start; i < end; i++) highest = Math.max(highest, peaks[i] ?? 0);
  return highest;
}

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)");
