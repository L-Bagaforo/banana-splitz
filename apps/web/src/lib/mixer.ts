import { STEM_LABELS, type StemName } from "@banana/shared";

export type MixerStatus = { kind: "loading"; loaded: number } | { kind: "ready" } | { kind: "failed"; message: string };

/** Sources are scheduled this far ahead, in seconds, so all of them start on the same sample. */
const LEAD = 0.02;
/** Time constant, in seconds, of the short fades that keep starts and stops from clicking. */
const SMOOTH = 0.003;

/** One stretch of playback, from a start or a seek until the next pause, seek or end. */
type Run = { startedAt: number; from: number; voices: { source: AudioBufferSourceNode; fade: GainNode }[] };

/**
 * Plays the stems of one song together on a single AudioContext clock.
 * Call `load` once, and `dispose` to stop the sound and free the decoded audio.
 */
export class Mixer {
  status: MixerStatus = { kind: "loading", loaded: 0 };
  playing = false;
  /** Length of the song in seconds; 0 until loaded. */
  duration = 0;

  readonly stems: readonly StemName[];
  readonly #url: (stem: StemName) => string;
  readonly #ctx: AudioContext;
  readonly #buffers = new Map<StemName, AudioBuffer>();
  readonly #listeners = new Set<() => void>();
  readonly #abort = new AbortController();
  #run: Run | null = null;
  /** Where playback stands while nothing plays. */
  #offset = 0;
  #frame = 0;

  // The previews are 44.1 kHz, so decoding at that rate avoids resampling them into something larger.
  constructor(stems: readonly StemName[], url: (stem: StemName) => string, ctx = new AudioContext({ sampleRate: 44100 })) {
    this.stems = stems;
    this.#url = url;
    this.#ctx = ctx;
  }

  /** `listener` runs after every change, and on every animation frame while playing. */
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Current position in seconds. */
  get position(): number {
    const run = this.#run;
    if (!run) return this.#offset;
    return Math.min(this.duration, run.from + Math.max(0, this.#ctx.currentTime - run.startedAt));
  }

  /** Fetches and decodes the stems that aren't loaded yet, so it also serves as "try again". */
  async load(): Promise<void> {
    const { signal } = this.#abort;
    this.status = { kind: "loading", loaded: this.#buffers.size };
    this.#notify();

    const failed: StemName[] = [];
    await Promise.all(
      this.stems
        .filter((stem) => !this.#buffers.has(stem))
        .map(async (stem) => {
          try {
            const res = await fetch(this.#url(stem), { signal });
            if (!res.ok) throw new Error(`The API answered ${res.status}.`);
            const buffer = await this.#ctx.decodeAudioData(await res.arrayBuffer());
            if (signal.aborted) return;
            this.#buffers.set(stem, buffer);
            this.status = { kind: "loading", loaded: this.#buffers.size };
            this.#notify();
          } catch {
            failed.push(stem);
          }
        }),
    );
    if (signal.aborted) return;

    if (failed.length > 0) {
      this.status = { kind: "failed", message: failedMessage(this.stems.filter((s) => failed.includes(s))) };
    } else {
      this.duration = Math.max(...[...this.#buffers.values()].map((b) => b.duration));
      this.status = { kind: "ready" };
    }
    this.#notify();
  }

  async play(): Promise<void> {
    if (this.status.kind !== "ready" || this.playing) return;
    this.playing = true;
    this.#notify();
    try {
      // Browsers keep a new AudioContext suspended until the first click.
      await this.#ctx.resume();
    } catch {
      this.playing = false;
      this.#notify();
      return;
    }
    // Paused, closed or already started while waiting.
    if (!this.playing || this.#run) return;
    if (this.#offset >= this.duration) this.#offset = 0;
    this.#start();
    this.#tick();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.#stop();
    this.#notify();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else void this.play();
  }

  seek(seconds: number): void {
    if (this.status.kind !== "ready") return;
    const running = this.#run !== null;
    this.#stop();
    this.#offset = Math.max(0, Math.min(this.duration, seconds));
    if (running) this.#start();
    this.#notify();
  }

  /** Stops the sound for good and lets go of the decoded audio. */
  dispose(): void {
    this.#abort.abort();
    this.playing = false;
    this.#stop();
    this.#buffers.clear();
    this.#listeners.clear();
    void this.#ctx.close();
  }

  #start(): void {
    const at = this.#ctx.currentTime + LEAD;
    const run: Run = { startedAt: at, from: this.#offset, voices: [] };
    let longest: AudioBufferSourceNode | null = null;
    for (const buffer of this.#buffers.values()) {
      const source = this.#ctx.createBufferSource();
      const fade = this.#ctx.createGain();
      source.buffer = buffer;
      fade.gain.value = 0;
      fade.gain.setTargetAtTime(1, at, SMOOTH);
      source.connect(fade).connect(this.#ctx.destination);
      source.start(at, this.#offset);
      run.voices.push({ source, fade });
      if (buffer.duration === this.duration) longest = source;
    }
    // Also fires after `stop`, but by then this is no longer the current run.
    if (longest) longest.onended = () => this.#run === run && this.#end();
    this.#run = run;
  }

  /** Fades out what is playing, if anything, and keeps the position. */
  #stop(): void {
    const run = this.#run;
    if (!run) return;
    this.#offset = this.position;
    this.#run = null;
    const now = this.#ctx.currentTime;
    for (const { source, fade } of run.voices) {
      fade.gain.cancelScheduledValues(now);
      fade.gain.setTargetAtTime(0, now, SMOOTH);
      source.stop(now + LEAD);
    }
  }

  #end(): void {
    this.#run = null;
    this.#offset = this.duration;
    this.playing = false;
    this.#notify();
  }

  #tick = (): void => {
    cancelAnimationFrame(this.#frame);
    if (!this.playing) return;
    this.#notify();
    this.#frame = requestAnimationFrame(this.#tick);
  };

  #notify(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

function failedMessage(stems: StemName[]): string {
  const names = stems.map((s) => STEM_LABELS[s]);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `Couldn’t load ${list}. Check that \`pnpm dev\` is running, then try again.`;
}
