import { STEM_LABELS, type Beats, type StemName, type TimeSignature } from "@banana/shared";
import { isAudible } from "./audible";
import { bpmRange, CLICK_LENGTH, clickGrid, type Grid } from "./beatGrid";
import { beatsIn, dragLoop, isInside, isSame, keepInside, loopBetween, moveEdge, SAME, shiftLoop, snapPoints, type Loop, type LoopEdge } from "./loop";
import { loadPitchCorrector, type PitchCorrector } from "./pitchCorrector";
import { clampVolume, DEFAULT_CLICK_VOLUME, gainOf } from "./volume";
import { normalize, readPeaks } from "./wave";

export type MixerStatus = { kind: "loading"; loaded: number } | { kind: "ready" } | { kind: "failed"; message: string };

/** Sources are scheduled this far ahead, in seconds, so all of them start on the same sample. */
const LEAD = 0.02;
/** Time constant, in seconds, of the short fades that keep starts and stops from clicking. */
const SMOOTH = 0.003;
/** Seconds of the fades at both ends of a loop. Without them, most repeats of a bass pop. */
const LOOP_FADE = 0.003;
/** Samples per second of those fades, which need no more. */
const FADE_RATE = 8000;
/** Browsers change a playback rate only at the start of a block of this many samples. */
const BLOCK = 128;
/** Metronome clicks are scheduled at most this far ahead, in seconds. */
const LOOKAHEAD = 0.1;
/** Seconds between two looks for clicks to schedule, without a pitch corrector to give the ticks. */
const CHECK_EVERY = 0.025;
const CLICK = { pitch: 1000, downbeatPitch: 1600, length: CLICK_LENGTH };

/** From `at` on the audio clock, the song is heard from `from` song seconds, at `rate`. Repeats of a loop count on, past its end. */
type Leg = { at: number; from: number; rate: number };

/**
 * One stretch of playback, from a start or a seek until the next pause, seek or end.
 * A new speed adds a leg, so `legs` has at least one, in order; the last ones may still be to come.
 * `loop` is what the sources repeat by themselves; changing it takes a new run.
 */
type Run = { legs: Leg[]; loop: Loop | null; voices: { source: AudioBufferSourceNode; fade: GainNode }[] };

/**
 * Plays the stems of one song together on a single AudioContext clock.
 *
 * Every stem plays at the same rate, and one pitch corrector on their mix brings the pitch back. At the song's own
 * speed the mix skips the corrector, but is delayed by as much, so changing over neither repeats nor skips any music.
 * What is heard is therefore always `#delay` behind the sources; positions and clicks go by what is heard.
 *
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
  /** Volumes from 0 to 1 that the user changed; the others are at 1. */
  readonly #levels = new Map<StemName, number>();

  /** The part that repeats. While there is one, the position is always inside it. */
  loop: Loop | null = null;
  /** The loop that a drag is pointing out, until it ends. */
  selection: Loop | null = null;
  /** What to add to the volume of the mix during one pass of the loop. */
  #loopFades: AudioBuffer | null = null;

  metronome = false;
  /** From 0 to 1. */
  metronomeVolume = DEFAULT_CLICK_VOLUME;
  /** undefined until `loadBeats` is done, null if the song has none. */
  beats: Beats | null | undefined = undefined;
  /** Set if the beats couldn't be fetched, which isn't the same as a song without any. */
  #retryBeats: (() => Promise<void>) | null = null;
  /** The tempo if the user changed it, which also changes the song's speed; null is the song's own. */
  customBpm: number | null = null;
  /** Whether the pitch corrector is missing or broke, so the song only plays at its own speed. */
  speedFailed = false;

  readonly stems: readonly StemName[];
  readonly #url: (stem: StemName) => string;
  readonly #ctx: AudioContext;
  readonly #loadCorrector: (ctx: AudioContext) => Promise<PitchCorrector>;
  /** undefined until loaded, null if that failed: then the song only plays at its own speed. */
  #corrector: PitchCorrector | null | undefined = undefined;
  /** All stems together, before the correction. */
  readonly #mix: GainNode;
  /** Volumes of the mix with and without correction. Only one of them is up. */
  readonly #corrected: GainNode;
  readonly #plain: GainNode;
  /** Opens and closes on starts and stops, after the delay, so a pause is heard at once. */
  readonly #gate: GainNode;
  readonly #buffers = new Map<StemName, AudioBuffer>();
  /** One gain per stem, 0 while it isn't heard, that outlives the runs. */
  readonly #volumes = new Map<StemName, GainNode>();
  /** The metronome's own gain, which mute and solo don't touch. */
  readonly #clickVolume: GainNode;
  /** The user's correction, or null to go by the detected bars. */
  #timeSignature: TimeSignature | null = null;
  /** Where the clicks go. */
  #grid: Grid = { times: [], accents: new Set() };
  /**
   * The volumes of two tones that always sound; a click opens one for a moment. Chrome skips a moment of the pitch
   * corrector now and then when a source ends or nodes are connected, so nothing that repeats during playback does that.
   */
  readonly #tone: GainNode;
  readonly #downbeatTone: GainNode;
  /** When the clicks that may still be cancelled start, ascending. */
  #scheduled: number[] = [];
  /** Index in the grid of the next click to schedule, and how often the loop has repeated by then. */
  #nextBeat = 0;
  #nextPass = 0;
  #clicking = false;
  /** Without a pitch corrector: a silent sound whose end is the cue to schedule more clicks. */
  #cue: ConstantSourceNode | null = null;
  readonly #silence: GainNode;
  readonly #listeners = new Set<() => void>();
  readonly #abort = new AbortController();
  #run: Run | null = null;
  /** Where playback stands while nothing plays. */
  #offset = 0;
  #frame = 0;

  // The previews are 44.1 kHz, so decoding at that rate avoids resampling them into something larger.
  constructor(
    stems: readonly StemName[],
    url: (stem: StemName) => string,
    ctx = new AudioContext({ sampleRate: 44100 }),
    loadCorrector: (ctx: AudioContext) => Promise<PitchCorrector> = loadPitchCorrector,
  ) {
    this.stems = stems;
    this.#url = url;
    this.#ctx = ctx;
    this.#loadCorrector = loadCorrector;
    for (const stem of stems) {
      const volume = ctx.createGain();
      this.#volumes.set(stem, volume);
    }
    this.#clickVolume = ctx.createGain();
    this.#clickVolume.gain.value = gainOf(this.metronomeVolume);
    this.#clickVolume.connect(ctx.destination);
    const tone = (pitch: number) => {
      const source = ctx.createOscillator();
      const volume = ctx.createGain();
      source.frequency.value = pitch;
      volume.gain.value = 0;
      source.connect(volume).connect(this.#clickVolume);
      source.start();
      return volume;
    };
    this.#tone = tone(CLICK.pitch);
    this.#downbeatTone = tone(CLICK.downbeatPitch);
    this.#silence = ctx.createGain();
    this.#silence.gain.value = 0;
    this.#silence.connect(ctx.destination);
    this.#gate = ctx.createGain();
    this.#gate.gain.value = 0;
    this.#gate.connect(ctx.destination);
    this.#plain = ctx.createGain();
    this.#plain.connect(this.#gate);
    this.#corrected = ctx.createGain();
    this.#corrected.gain.value = 0;
    this.#corrected.connect(this.#gate);
    this.#mix = ctx.createGain();
    for (const volume of this.#volumes.values()) volume.connect(this.#mix);
  }

  /** `listener` runs after every change, and on every animation frame while playing. */
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Where the song is, in seconds. */
  get position(): number {
    const run = this.#run;
    if (!run) return this.#offset;
    const played = this.#played(run);
    return run.loop ? played - passes(played, run.loop) * lengthOf(run.loop) : Math.min(this.duration, played);
  }

  /** Like the position, but repeats of a loop count on, past its end. */
  #played({ legs }: Run): number {
    const now = this.#ctx.currentTime;
    const leg = legs.findLast((l) => l.at <= now) ?? legs[0]!;
    return leg.from + Math.max(0, now - leg.at) * leg.rate;
  }

  /** When `played` is reached, on the audio clock. */
  #timeOf(played: number, { legs }: Run): number {
    const leg = legs.findLast((l) => l.from <= played) ?? legs[0]!;
    return leg.at + (played - leg.from) / leg.rate;
  }

  /** Seconds from a stem's sound being played to it being heard. */
  get #delay(): number {
    return this.#corrector?.delay ?? 0;
  }

  /** Fetches and decodes the stems that aren't loaded yet, so it also serves as "try again", for failed beats too. */
  async load(): Promise<void> {
    const { signal } = this.#abort;
    void this.#retryBeats?.();
    this.status = { kind: "loading", loaded: this.#buffers.size };
    this.#notify();

    const failed: StemName[] = [];
    await Promise.all([
      this.#prepareCorrector(),
      ...this.stems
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
    ]);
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

  /** Connects the mix to the output, through the corrector if it loads. */
  async #prepareCorrector(): Promise<void> {
    if (this.#corrector !== undefined) return;
    const { signal } = this.#abort;
    const corrector = await this.#loadCorrector(this.#ctx).catch((error: unknown) => {
      // Closing the song also stops the loading.
      if (!signal.aborted) console.warn("The pitch corrector didn't load, so the speed can't be changed.", error);
      return null;
    });
    if (signal.aborted) return;
    if (corrector) {
      const delay = this.#ctx.createDelay();
      delay.delayTime.value = corrector.delay;
      this.#mix.connect(delay).connect(this.#plain);
      this.#mix.connect(corrector.node).connect(this.#corrected);
      corrector.onTick(() => this.#clicking && this.#scheduleClicks());
      corrector.onError(() => {
        this.setBpm(null);
        this.speedFailed = true;
        if (this.#clicking) this.#scheduleClicks();
        this.#notify();
      });
    } else {
      this.#mix.connect(this.#plain);
      this.speedFailed = true;
    }
    this.#corrector = corrector;
    this.#notify();
  }

  /** Separate from `load`, so slow or missing beats never hold up the stems. */
  async loadBeats(fetchBeats: (signal: AbortSignal) => Promise<Beats | null>): Promise<void> {
    const { signal } = this.#abort;
    this.beats = undefined;
    this.#retryBeats = null;
    const beats = await fetchBeats(signal).catch(() => {
      this.#retryBeats = () => this.loadBeats(fetchBeats);
      return null;
    });
    if (signal.aborted) return;
    this.beats = beats;
    if (beats) this.#grid = clickGrid(beats, this.#timeSignature);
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

  /** Goes to a place in the song. Outside the loop, that ends the loop. */
  seek(seconds: number): void {
    if (this.status.kind !== "ready") return;
    const to = this.#clamp(seconds);
    if (this.loop && !isInside(to, this.loop)) this.loop = null;
    this.#moveTo(to);
  }

  /** Goes on from `position`, with the loop as it is now. */
  #moveTo(position: number): void {
    const running = this.#run !== null;
    this.#stop();
    this.#offset = position;
    if (running) this.#start();
    this.#notify();
  }

  /** The loop to show: the one being dragged, or else the one that plays. */
  get shownLoop(): Loop | null {
    return this.selection ?? this.loop;
  }

  /** How many beats the shown loop has; 0 without a loop or beats. */
  get loopBeats(): number {
    return this.shownLoop && this.beats ? beatsIn(this.shownLoop, this.beats.beats) : 0;
  }

  /** Shows the loop for a drag between two places, snapped to the beats, while the song plays on as it was. */
  selectLoop(from: number, to: number): void {
    if (this.status.kind !== "ready") return;
    const next = loopBetween(from, to, this.#snapPoints, this.duration);
    if (this.selection?.start === next.start && this.selection.end === next.end) return;
    this.selection = next;
    this.#notify();
  }

  /** Shows the loop as moved by a drag of `seconds`, on the beats, while the old one plays on. */
  dragLoop(seconds: number): void {
    if (!this.loop) return;
    const next = dragLoop(this.loop, seconds, this.#snapPoints, this.duration);
    // Back where it was, there is nothing to apply, so the song won't restart either.
    this.selection = isSame(next, this.loop) ? null : next;
    this.#notify();
  }

  /** Ends the drag: the song repeats what it pointed out, from its start. */
  applySelection(): void {
    const loop = this.selection;
    this.selection = null;
    if (loop) this.#setLoop(loop);
  }

  /** Ends the drag without a change. */
  cancelSelection(): void {
    this.selection = null;
    this.#notify();
  }

  /** Moves one end of the loop by `by` beats, or by tenths of a second without beats. */
  moveLoop(edge: LoopEdge, by: number): void {
    if (!this.loop) return;
    this.#changeLoop(this.loop, moveEdge(this.loop, edge, by, this.#snapPoints, this.duration));
  }

  /** Moves the whole loop by `by` beats, or by tenths of a second without beats. */
  shiftLoop(by: number): void {
    if (this.loop) this.#changeLoop(this.loop, shiftLoop(this.loop, by, this.#snapPoints, this.duration));
  }

  /** Keeps the place in the song if it can. Nothing to restart for when the loop can't move any further. */
  #changeLoop(from: Loop, to: Loop): void {
    if (!isSame(from, to)) this.#setLoop(to, this.position);
  }

  /** Plays on from here without repeating. */
  clearLoop(): void {
    if (!this.loop) return;
    const { position } = this;
    this.loop = null;
    this.#moveTo(position);
  }

  get #snapPoints(): number[] | null {
    return snapPoints(this.beats?.beats, this.duration);
  }

  /** Goes on from `position`, or from the start of the loop without one or if that is outside of it. */
  #setLoop({ start, end }: Loop, position?: number): void {
    // Whole samples that every stem has, so the stems and the position can't drift apart, however often it repeats.
    const { sampleRate } = this.#ctx;
    const shortest = Math.min(...[...this.#buffers.values()].map((b) => b.duration));
    const loop = {
      start: Math.round(start * sampleRate) / sampleRate,
      end: Math.min(Math.round(end * sampleRate), Math.floor(shortest * sampleRate)) / sampleRate,
    };
    if (loop.start < loop.end) {
      this.loop = loop;
      this.#loopFades = this.#makeFades(lengthOf(loop));
      this.#moveTo(position === undefined ? loop.start : keepInside(position, loop));
    } else this.#notify();
  }

  /** 0, which changes nothing, except close to both ends, where it goes to -1 and so silences the mix. */
  #makeFades(length: number): AudioBuffer {
    // One sample more, so the loop never ends after it.
    const buffer = this.#ctx.createBuffer(1, Math.ceil(length * FADE_RATE) + 1, FADE_RATE);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const toEnd = Math.max(0, Math.min(i / FADE_RATE, length - i / FADE_RATE));
      if (toEnd < LOOP_FADE) data[i] = -(1 + Math.cos((Math.PI * toEnd) / LOOP_FADE)) / 2;
    }
    return buffer;
  }

  toggleMute(stem: StemName): void {
    this.#flip(this.muted, stem);
  }

  toggleSolo(stem: StemName): void {
    this.#flip(this.soloed, stem);
  }

  volumeOf(stem: StemName): number {
    return this.#levels.get(stem) ?? 1;
  }

  /** From 0 to 1. A muted stem stays muted. */
  setVolume(stem: StemName, volume: number): void {
    this.#levels.set(stem, clampVolume(volume));
    this.#applyVolumes();
  }

  setMetronomeVolume(volume: number): void {
    this.metronomeVolume = clampVolume(volume);
    // Otherwise it is closed, and opens at this volume.
    if (this.#clicking) this.#clickVolume.gain.setTargetAtTime(gainOf(this.metronomeVolume), this.#ctx.currentTime, SMOOTH);
    this.#notify();
  }

  toggleMetronome(): void {
    if (!this.beats) return;
    this.metronome = !this.metronome;
    if (this.metronome) this.#startClicks();
    else this.#stopClicks();
    this.#notify();
  }

  /** Changes which clicks are accented, and for 6/8 and 12/8 how many there are, while the song plays on. null goes by the detected bars. */
  setTimeSignature(timeSignature: TimeSignature | null): void {
    if (timeSignature === this.#timeSignature) return;
    this.#timeSignature = timeSignature;
    if (!this.beats) return;
    const clicking = this.#clicking;
    this.#stopClicks();
    this.#grid = clickGrid(this.beats, timeSignature);
    if (clicking) this.#startClicks();
  }

  /** The detected tempo, as shown; 0 without beats. */
  get detectedBpm(): number {
    return Math.round(this.beats?.bpm ?? 0);
  }

  /** The tempo of the song as it plays, as shown; 0 without beats. */
  get bpm(): number {
    return this.customBpm ?? this.detectedBpm;
  }

  /** How fast the song plays; 1 is its own speed. From the exact detected tempo, not the rounded one that is shown. */
  get rate(): number {
    return this.customBpm === null || !this.beats ? 1 : this.customBpm / this.beats.bpm;
  }

  /** The lowest and highest BPM that `setBpm` takes. */
  get minBpm(): number {
    return bpmRange(this.beats?.bpm ?? 0).min;
  }
  get maxBpm(): number {
    return bpmRange(this.beats?.bpm ?? 0).max;
  }

  get canSetBpm(): boolean {
    return !!this.beats && !!this.#corrector && !this.speedFailed;
  }

  /** Changes the speed of the song and its clicks, never the pitch. `null` or the detected tempo is the song's own speed. */
  setBpm(bpm: number | null): void {
    if (!this.canSetBpm) return;
    const wanted = bpm === null ? null : Math.max(this.minBpm, Math.min(this.maxBpm, Math.round(bpm)));
    const custom = wanted === this.detectedBpm ? null : wanted;
    if (custom === this.customBpm) return;
    this.customBpm = custom;
    this.#changeRate();
    this.#notify();
  }

  /** Plays on at the new rate without a restart. The clicks need nothing: none is scheduled as far ahead as this is heard. */
  #changeRate(): void {
    const { rate } = this;
    const { sampleRate } = this.#ctx;
    const block = Math.ceil(((this.#ctx.currentTime + LEAD) * sampleRate) / BLOCK);
    const at = (block * BLOCK) / sampleRate;
    const heardAt = at + this.#delay;

    const run = this.#run;
    if (run) {
      // Half a sample early, so rounding can't push the change into the next block. Such errors would add up.
      for (const { source } of run.voices) source.playbackRate.setValueAtTime(rate, at - 0.5 / sampleRate);
      const last = run.legs.at(-1)!;
      const now = this.#ctx.currentTime;
      const current = Math.max(0, run.legs.findLastIndex((l) => l.at <= now));
      run.legs = [...run.legs.slice(current), { at: heardAt, from: last.from + (heardAt - last.at) * last.rate, rate }];
    }
    this.#corrector!.setRate(rate, at);
    this.#plain.gain.setTargetAtTime(rate === 1 ? 1 : 0, heardAt, SMOOTH);
    this.#corrected.gain.setTargetAtTime(rate === 1 ? 0 : 1, heardAt, SMOOTH);
  }

  isAudible(stem: StemName): boolean {
    return this.volumeOf(stem) > 0 && isAudible(stem, this.muted, this.soloed);
  }

  #flip(set: Set<StemName>, stem: StemName): void {
    if (!set.delete(stem)) set.add(stem);
    this.#applyVolumes();
  }

  /** Changes only the gains, so the song plays on; the short fade avoids a click. */
  #applyVolumes(): void {
    for (const [stem, { gain }] of this.#volumes) {
      gain.setTargetAtTime(this.isAudible(stem) ? gainOf(this.volumeOf(stem)) : 0, this.#ctx.currentTime, SMOOTH);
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
    const { rate } = this;
    const heardAt = at + this.#delay;
    const run: Run = { legs: [{ at: heardAt, from: this.#offset, rate }], loop: this.loop, voices: [] };
    let longest: AudioBufferSourceNode | null = null;
    for (const [stem, buffer] of this.#buffers) {
      const source = this.#ctx.createBufferSource();
      const fade = this.#ctx.createGain();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      if (run.loop) {
        source.loopStart = run.loop.start;
        source.loopEnd = run.loop.end;
        source.loop = true;
      }
      source.connect(fade).connect(this.#volumes.get(stem)!);
      source.start(at, this.#offset);
      run.voices.push({ source, fade });
      if (buffer.duration === this.duration) longest = source;
    }
    if (run.loop) {
      // Repeats together with the stems, at any speed, so the fades need no scheduling.
      const source = this.#ctx.createBufferSource();
      const fade = this.#ctx.createGain();
      source.buffer = this.#loopFades;
      source.playbackRate.value = rate;
      source.loopEnd = lengthOf(run.loop);
      source.loop = true;
      source.connect(fade).connect(this.#mix.gain);
      source.start(at, Math.max(0, this.#offset - run.loop.start));
      run.voices.push({ source, fade });
    }
    // Never fires while a loop repeats. Also fires after `stop`, but by then this is no longer the current run.
    if (longest) longest.onended = () => this.#run === run && this.#endAfterDelay(run);
    this.#gate.gain.setTargetAtTime(1, heardAt, SMOOTH);
    this.#run = run;
    this.#startClicks();
  }

  /** Fades out what is playing, if anything, and keeps the position. */
  #stop(): void {
    const run = this.#run;
    if (!run) return;
    this.#offset = this.position;
    this.#run = null;
    this.#stopClicks();
    const now = this.#ctx.currentTime;
    this.#gate.gain.cancelScheduledValues(now);
    this.#gate.gain.setTargetAtTime(0, now, SMOOTH);
    for (const { source, fade } of run.voices) {
      fade.gain.cancelScheduledValues(now);
      fade.gain.setTargetAtTime(0, now, SMOOTH);
      source.stop(now + LEAD);
    }
  }

  /** Clicks from the next beat on, if the song is playing and the metronome is on. */
  #startClicks(): void {
    if (!this.#run || !this.beats || !this.metronome) return;
    this.#nextBeat = this.#indexFrom(this.position);
    this.#nextPass = this.#run.loop ? passes(this.#played(this.#run), this.#run.loop) : 0;
    this.#clicking = true;
    // Stopping may have closed it.
    this.#clickVolume.gain.cancelScheduledValues(this.#ctx.currentTime);
    this.#clickVolume.gain.setValueAtTime(gainOf(this.metronomeVolume), this.#ctx.currentTime);
    this.#scheduleClicks();
  }

  /** Index in the grid of the first click at or after `position`. */
  #indexFrom(position: number): number {
    const i = this.#grid.times.findIndex((time) => time >= position - SAME);
    return i === -1 ? this.#grid.times.length : i;
  }

  /**
   * Schedules the clicks of the next moment on the stems' clock. The ticks of the pitch corrector do it again;
   * without one, a silent sound does. Not a timer, because browsers slow those down in background tabs.
   */
  #scheduleClicks(): void {
    const run = this.#run;
    if (!run) return;
    const { times, accents } = this.#grid;
    const now = this.#ctx.currentTime;
    this.#scheduled = this.#scheduled.filter((at) => at >= now);
    // No further than a change of speed takes to be heard, so a scheduled click is never in the wrong place.
    const until = now + Math.min(LOOKAHEAD, this.#delay || LOOKAHEAD);
    const { loop } = run;
    // A beat at the end of the loop is the one at its start.
    const end = loop ? loop.end - SAME : this.duration;
    const inTime = (i: number) => i < times.length && times[i]! < end;
    for (;;) {
      if (!inTime(this.#nextBeat)) {
        const first = loop ? this.#indexFrom(loop.start) : times.length;
        if (!inTime(first)) break;
        this.#nextBeat = first;
        this.#nextPass++;
      }
      const beat = times[this.#nextBeat]!;
      const at = this.#timeOf(loop ? beat + this.#nextPass * lengthOf(loop) : beat, run);
      if (at > until) break;
      // A beat that has already passed, after the page froze for a moment, is left out rather than played late.
      if (at >= now) this.#click(at, accents.has(beat));
      this.#nextBeat++;
    }

    if (this.#corrector && !this.speedFailed) return;
    const cue = this.#after(CHECK_EVERY, () => this.#cue === cue && this.#scheduleClicks());
    this.#cue = cue;
  }

  /** Calls back when a silent sound of this many seconds ends. */
  #after(seconds: number, callback: () => void): ConstantSourceNode {
    const now = this.#ctx.currentTime;
    const cue = this.#ctx.createConstantSource();
    cue.connect(this.#silence);
    cue.onended = () => {
      cue.disconnect();
      callback();
    };
    cue.start(now);
    cue.stop(now + seconds);
    return cue;
  }

  #click(at: number, downbeat: boolean): void {
    const { gain } = downbeat ? this.#downbeatTone : this.#tone;
    gain.setValueAtTime(0, at);
    gain.linearRampToValueAtTime(1, at + 0.001);
    gain.exponentialRampToValueAtTime(0.001, at + CLICK.length);
    gain.setValueAtTime(0, at + CLICK.length);
    this.#scheduled.push(at);
  }

  /** Cancels the clicks still to come, and fades out one that is sounding. */
  #stopClicks(): void {
    if (!this.#clicking) return;
    this.#clicking = false;
    this.#cue = null;
    const now = this.#ctx.currentTime;
    const next = this.#scheduled.find((at) => at >= now);
    if (next !== undefined) for (const { gain } of [this.#tone, this.#downbeatTone]) gain.cancelScheduledValues(next);
    this.#scheduled = [];
    this.#clickVolume.gain.setTargetAtTime(0, now, SMOOTH);
  }

  /** The sources have ended, but their last moment is still on its way through the delay. */
  #endAfterDelay(run: Run): void {
    if (this.#delay === 0) this.#end();
    else this.#after(this.#delay, () => this.#run === run && this.#end());
  }

  #end(): void {
    this.#run = null;
    this.#gate.gain.setTargetAtTime(0, this.#ctx.currentTime, SMOOTH);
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

const lengthOf = ({ start, end }: Loop) => end - start;

/** How often the loop has repeated once `played` is reached. */
const passes = (played: number, loop: Loop) => Math.max(0, Math.floor((played - loop.start) / lengthOf(loop)));

function failedMessage(stems: StemName[]): string {
  const names = stems.map((s) => STEM_LABELS[s]);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `Couldn’t load ${list}. Check that \`pnpm dev\` is running, then try again.`;
}
