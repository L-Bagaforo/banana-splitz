import { STEM_LABELS, type Beats, type StemName } from "@banana/shared";
import { isAudible } from "./audible";
import { detectedGrid, evenGrid, MAX_BPM, MIN_BPM, type Grid } from "./beatGrid";
import { normalize, readPeaks } from "./wave";

export type MixerStatus = { kind: "loading"; loaded: number } | { kind: "ready" } | { kind: "failed"; message: string };

/** Sources are scheduled this far ahead, in seconds, so all of them start on the same sample. */
const LEAD = 0.02;
/** Time constant, in seconds, of the short fades that keep starts and stops from clicking. */
const SMOOTH = 0.003;
/** Metronome clicks are scheduled this far ahead, in seconds. */
const LOOKAHEAD = 0.1;
/** Seconds between two looks for clicks to schedule. */
const CHECK_EVERY = 0.025;
const CLICK = { pitch: 1000, downbeatPitch: 1600, length: 0.05, volume: 0.5 };

/** One stretch of playback, from a start or a seek until the next pause, seek or end. */
type Run = { startedAt: number; from: number; voices: { source: AudioBufferSourceNode; fade: GainNode }[] };

type Click = { at: number; source: OscillatorNode; fade: GainNode };

/**
 * Plays the stems of one song together on a single AudioContext clock.
 * Call `load` once, and `dispose` to stop the sound and free the decoded audio.
 */
export class Mixer {
  status: MixerStatus = { kind: "loading", loaded: 0 };
  playing = false;
  /** Length of the song in seconds; 0 until loaded. */
  duration = 0;
  /** Each stem's waveform, from 0 to 1; empty until loaded. */
  readonly peaks = new Map<StemName, Float32Array>();

  readonly muted = new Set<StemName>();
  readonly soloed = new Set<StemName>();

  metronome = false;
  /** undefined until `loadBeats` is done, null if the song has none. */
  beats: Beats | null | undefined = undefined;
  /** The tempo of the clicks if the user changed it; null follows the detected beats. */
  customBpm: number | null = null;

  readonly stems: readonly StemName[];
  readonly #url: (stem: StemName) => string;
  readonly #ctx: AudioContext;
  readonly #buffers = new Map<StemName, AudioBuffer>();
  /** One volume per stem, 1 or 0, that outlives the runs. */
  readonly #volumes = new Map<StemName, GainNode>();
  /** The metronome's own volume, which mute and solo don't touch. */
  readonly #clickVolume: GainNode;
  /** Where the clicks go. */
  #grid: Grid = { times: [], accents: new Set() };
  /** Clicks that are scheduled or sounding. */
  readonly #clicks = new Set<Click>();
  /** When the last click before a tempo change sounded, on the audio clock; -Infinity if none did in this run. */
  #heardAt = -Infinity;
  /** When the clicks were last started, on the audio clock. */
  #clicksFrom = 0;
  /** Index in the grid of the next click to schedule. */
  #nextBeat = 0;
  /** A silent sound whose end is the cue to schedule more clicks. */
  #cue: ConstantSourceNode | null = null;
  readonly #silence: GainNode;
  readonly #listeners = new Set<() => void>();
  readonly #abort = new AbortController();
  #run: Run | null = null;
  /** Where playback stands while nothing plays. */
  #offset = 0;
  /** Where a drag is pointing, until it ends. */
  #scrub: number | null = null;
  #frame = 0;

  // The previews are 44.1 kHz, so decoding at that rate avoids resampling them into something larger.
  constructor(stems: readonly StemName[], url: (stem: StemName) => string, ctx = new AudioContext({ sampleRate: 44100 })) {
    this.stems = stems;
    this.#url = url;
    this.#ctx = ctx;
    for (const stem of stems) {
      const volume = ctx.createGain();
      volume.connect(ctx.destination);
      this.#volumes.set(stem, volume);
    }
    this.#clickVolume = ctx.createGain();
    this.#clickVolume.gain.value = CLICK.volume;
    this.#clickVolume.connect(ctx.destination);
    this.#silence = ctx.createGain();
    this.#silence.gain.value = 0;
    this.#silence.connect(ctx.destination);
  }

  /** `listener` runs after every change, and on every animation frame while playing. */
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Position to show, in seconds: where the song is, or where a drag is pointing. */
  get position(): number {
    return this.#scrub ?? this.#clock;
  }

  get #clock(): number {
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
      for (const [stem, buffer] of this.#buffers) this.peaks.set(stem, readPeaks(buffer, this.duration));
      normalize(this.peaks.values());
      this.status = { kind: "ready" };
    }
    this.#notify();
  }

  /** Separate from `load`, so slow or missing beats never hold up the stems. */
  async loadBeats(fetchBeats: (signal: AbortSignal) => Promise<Beats | null>): Promise<void> {
    const { signal } = this.#abort;
    const beats = await fetchBeats(signal).catch(() => null);
    if (signal.aborted) return;
    this.beats = beats;
    this.#layGrid();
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

  /** Shows a new position without playing from it yet, so dragging doesn't stutter. `null` drops it; `seek` goes there. */
  scrub(seconds: number | null): void {
    if (this.status.kind !== "ready") return;
    this.#scrub = seconds === null ? null : this.#clamp(seconds);
    this.#notify();
  }

  seek(seconds: number): void {
    if (this.status.kind !== "ready") return;
    this.#scrub = null;
    const running = this.#run !== null;
    this.#stop();
    this.#offset = this.#clamp(seconds);
    if (running) this.#start();
    this.#notify();
  }

  toggleMute(stem: StemName): void {
    this.#flip(this.muted, stem);
  }

  toggleSolo(stem: StemName): void {
    this.#flip(this.soloed, stem);
  }

  toggleMetronome(): void {
    if (!this.beats) return;
    this.metronome = !this.metronome;
    if (this.metronome) this.#startClicks();
    else this.#stopClicks();
    this.#notify();
  }

  /** The detected tempo, as shown; 0 without beats. */
  get detectedBpm(): number {
    return Math.round(this.beats?.bpm ?? 0);
  }

  /** The tempo of the clicks, as shown; 0 without beats. */
  get bpm(): number {
    return this.customBpm ?? this.detectedBpm;
  }

  /** Changes the tempo of the clicks, never the song's speed. `null` or the detected tempo follows the detected beats. */
  setBpm(bpm: number | null): void {
    if (!this.beats) return;
    const wanted = bpm === null ? null : Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(bpm)));
    const custom = wanted === this.detectedBpm ? null : wanted;
    if (custom === this.customBpm) return;
    this.customBpm = custom;
    this.#layGrid();
    this.#retimeClicks();
    this.#notify();
  }

  isAudible(stem: StemName): boolean {
    return isAudible(stem, this.muted, this.soloed);
  }

  /** Changes only the volumes, so the song plays on; the short fade avoids a click. */
  #flip(set: Set<StemName>, stem: StemName): void {
    if (!set.delete(stem)) set.add(stem);
    for (const [name, volume] of this.#volumes) {
      volume.gain.setTargetAtTime(this.isAudible(name) ? 1 : 0, this.#ctx.currentTime, SMOOTH);
    }
    this.#notify();
  }

  /** Stops the sound for good and lets go of the decoded audio. */
  dispose(): void {
    this.#abort.abort();
    this.playing = false;
    this.#stop();
    this.#buffers.clear();
    this.peaks.clear();
    this.#listeners.clear();
    void this.#ctx.close();
  }

  #start(): void {
    const at = this.#ctx.currentTime + LEAD;
    const run: Run = { startedAt: at, from: this.#offset, voices: [] };
    let longest: AudioBufferSourceNode | null = null;
    for (const [stem, buffer] of this.#buffers) {
      const source = this.#ctx.createBufferSource();
      const fade = this.#ctx.createGain();
      source.buffer = buffer;
      fade.gain.value = 0;
      fade.gain.setTargetAtTime(1, at, SMOOTH);
      source.connect(fade).connect(this.#volumes.get(stem)!);
      source.start(at, this.#offset);
      run.voices.push({ source, fade });
      if (buffer.duration === this.duration) longest = source;
    }
    // Also fires after `stop`, but by then this is no longer the current run.
    if (longest) longest.onended = () => this.#run === run && this.#end();
    this.#run = run;
    this.#layGrid();
    this.#startClicks();
  }

  /** Fades out what is playing, if anything, and keeps the position. */
  #stop(): void {
    const run = this.#run;
    if (!run) return;
    this.#offset = this.#clock;
    this.#run = null;
    this.#stopClicks();
    const now = this.#ctx.currentTime;
    for (const { source, fade } of run.voices) {
      fade.gain.cancelScheduledValues(now);
      fade.gain.setTargetAtTime(0, now, SMOOTH);
      source.stop(now + LEAD);
    }
  }

  /** Clicks from the next beat on, if the song is playing and the metronome is on. */
  #startClicks(): void {
    if (!this.#run || !this.beats || !this.metronome) return;
    this.#heardAt = -Infinity;
    this.#clicksFrom = Math.max(this.#ctx.currentTime, this.#run.startedAt);
    this.#nextBeat = this.#indexFrom(this.#clock);
    this.#scheduleClicks();
  }

  #layGrid(): void {
    if (!this.beats) return;
    this.#grid = this.customBpm === null ? detectedGrid(this.beats) : evenGrid(this.beats, this.customBpm, this.#clock, this.duration);
  }

  /** Index in the grid of the first click at or after `position`. */
  #indexFrom(position: number): number {
    const i = this.#grid.times.findIndex((time) => time >= position);
    return i === -1 ? this.#grid.times.length : i;
  }

  /** Moves on to a new grid while clicking, at most half a click early or late, so no click is doubled or lost. */
  #retimeClicks(): void {
    const run = this.#run;
    if (!run || !this.metronome) return;
    const now = this.#ctx.currentTime;
    for (const click of this.#clicks) {
      // One that is sounding, or about to, plays to its end.
      if (click.at < now + LEAD) {
        this.#heardAt = Math.max(this.#heardAt, click.at);
      } else {
        click.source.stop(now);
        click.fade.disconnect();
        this.#clicks.delete(click);
      }
    }

    const { times, accents } = this.#grid;
    const gap = 60 / this.bpm;
    const earliest = this.#heardAt + gap / 2;
    const at = (i: number) => run.startedAt + times[i]! - run.from;
    this.#nextBeat = this.#indexFrom(this.#clock);
    // A faster tempo can move a click that was about to sound to just before now. Play that one at once.
    const passed = this.#nextBeat - 1;
    if (passed >= 0 && at(passed) >= Math.max(earliest, this.#clicksFrom) && now - at(passed) < gap / 4) {
      this.#click(now, accents.has(times[passed]!));
    }
    while (this.#nextBeat < times.length && at(this.#nextBeat) < earliest) this.#nextBeat++;
    this.#scheduleClicks();
  }

  /**
   * Schedules the clicks of the next moment on the stems' clock, then sets a cue to do it again.
   * The cue is a sound because browsers slow down timers in background tabs, but not the audio clock.
   */
  #scheduleClicks(): void {
    const run = this.#run;
    if (!run) return;
    const { times, accents } = this.#grid;
    const now = this.#ctx.currentTime;
    for (; this.#nextBeat < times.length; this.#nextBeat++) {
      const beat = times[this.#nextBeat]!;
      const at = run.startedAt + beat - run.from;
      if (at > now + LOOKAHEAD || beat >= this.duration) break;
      // A beat that has already passed, after the page froze for a moment, is left out rather than played late.
      if (at >= now) this.#click(at, accents.has(beat));
    }

    const cue = this.#ctx.createConstantSource();
    cue.connect(this.#silence);
    cue.onended = () => {
      cue.disconnect();
      if (this.#cue === cue) this.#scheduleClicks();
    };
    cue.start(now);
    cue.stop(now + CHECK_EVERY);
    this.#cue = cue;
  }

  #click(at: number, downbeat: boolean): void {
    const source = this.#ctx.createOscillator();
    const fade = this.#ctx.createGain();
    const click: Click = { at, source, fade };
    source.frequency.value = downbeat ? CLICK.downbeatPitch : CLICK.pitch;
    fade.gain.value = 0;
    fade.gain.setValueAtTime(0, at);
    fade.gain.linearRampToValueAtTime(1, at + 0.001);
    fade.gain.exponentialRampToValueAtTime(0.001, at + CLICK.length);
    source.connect(fade).connect(this.#clickVolume);
    source.onended = () => {
      fade.disconnect();
      if (this.#clicks.delete(click)) this.#heardAt = Math.max(this.#heardAt, at);
    };
    source.start(at);
    source.stop(at + CLICK.length);
    this.#clicks.add(click);
  }

  /** Cancels the clicks still to come, and fades out one that is sounding. */
  #stopClicks(): void {
    this.#cue = null;
    const now = this.#ctx.currentTime;
    for (const { at, source, fade } of this.#clicks) {
      if (at >= now) {
        source.stop(now);
        fade.disconnect();
      } else {
        fade.gain.cancelScheduledValues(now);
        fade.gain.setTargetAtTime(0, now, SMOOTH);
        source.stop(now + LEAD);
      }
    }
    this.#clicks.clear();
  }

  #end(): void {
    this.#run = null;
    this.#stopClicks();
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

  #clamp(seconds: number): number {
    return Math.max(0, Math.min(this.duration, seconds));
  }

  #notify(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

function failedMessage(stems: StemName[]): string {
  const names = stems.map((s) => STEM_LABELS[s]);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `Couldn’t load ${list}. Check that \`pnpm dev\` is running, then try again.`;
}
