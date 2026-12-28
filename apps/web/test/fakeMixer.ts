import type { Beats, StemName } from "@banana/shared";
import { act } from "@testing-library/react";
import { vi } from "vitest";
import { isAudible } from "../src/lib/audible";
import { bpmRange } from "../src/lib/beatGrid";
import { beatsIn, dragLoop, isInside, isSame, loopBetween, moveEdge, shiftLoop, snapPoints, type Loop, type LoopEdge } from "../src/lib/loop";
import type { Mixer, MixerStatus } from "../src/lib/mixer";
import { DEFAULT_CLICK_VOLUME } from "../src/lib/volume";

export const BEATS: Beats = { bpm: 120, beats: [0, 0.5, 1, 1.5], downbeats: [0] };

/** The state and rules of the real Mixer that the components see, without any audio. mixer.test.ts covers the real one. */
export class FakeMixer {
  static made: FakeMixer[] = [];

  status: MixerStatus = { kind: "loading", loaded: 0 };
  playing = false;
  position = 0;
  duration = 0;
  peaks = new Map<StemName, Float32Array>();
  muted = new Set<StemName>();
  soloed = new Set<StemName>();
  loop: Loop | null = null;
  selection: Loop | null = null;
  metronome = false;
  metronomeVolume = DEFAULT_CLICK_VOLUME;
  #volumes = new Map<StemName, number>();
  beats: Beats | null | undefined = undefined;
  customBpm: number | null = null;
  speedFailed = false;
  stems: readonly StemName[];
  #listeners = new Set<() => void>();

  constructor(stems: readonly StemName[]) {
    this.stems = stems;
    FakeMixer.made.push(this);
  }

  load = vi.fn(async () => {});
  loadBeats = vi.fn(async () => {});
  dispose = vi.fn();
  setTimeSignature = vi.fn();
  seek = vi.fn((seconds: number) => {
    this.position = Math.max(0, Math.min(this.duration, seconds));
    if (this.loop && !isInside(this.position, this.loop)) this.loop = null;
    this.#notify();
  });

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  #notify() {
    for (const listener of [...this.#listeners]) listener();
  }

  toggle() {
    this.playing = !this.playing;
    this.#notify();
  }
  toggleMute(stem: StemName) {
    this.#flip(this.muted, stem);
  }
  toggleSolo(stem: StemName) {
    this.#flip(this.soloed, stem);
  }
  #flip(set: Set<StemName>, stem: StemName) {
    if (!set.delete(stem)) set.add(stem);
    this.#notify();
  }
  isAudible(stem: StemName) {
    return this.volumeOf(stem) > 0 && isAudible(stem, this.muted, this.soloed);
  }
  volumeOf(stem: StemName) {
    return this.#volumes.get(stem) ?? 1;
  }
  setVolume(stem: StemName, volume: number) {
    this.#volumes.set(stem, volume);
    this.#notify();
  }
  setMetronomeVolume(volume: number) {
    this.metronomeVolume = volume;
    this.#notify();
  }
  toggleMetronome() {
    this.metronome = !this.metronome;
    this.#notify();
  }

  get #points() {
    return snapPoints(this.beats?.beats, this.duration);
  }
  get shownLoop() {
    return this.selection ?? this.loop;
  }
  get loopBeats() {
    return this.shownLoop && this.beats ? beatsIn(this.shownLoop, this.beats.beats) : 0;
  }
  selectLoop(from: number, to: number) {
    this.selection = loopBetween(from, to, this.#points, this.duration);
    this.#notify();
  }
  dragLoop(seconds: number) {
    if (!this.loop) return;
    const next = dragLoop(this.loop, seconds, this.#points, this.duration);
    this.selection = isSame(next, this.loop) ? null : next;
    this.#notify();
  }
  applySelection() {
    if (!this.selection) return;
    this.loop = this.selection;
    this.selection = null;
    this.position = this.loop.start;
    this.#notify();
  }
  shiftLoop(by: number) {
    if (this.loop) this.loop = shiftLoop(this.loop, by, this.#points, this.duration);
    this.#notify();
  }
  cancelSelection() {
    this.selection = null;
    this.#notify();
  }
  moveLoop(edge: LoopEdge, by: number) {
    if (this.loop) this.loop = moveEdge(this.loop, edge, by, this.#points, this.duration);
    this.#notify();
  }
  clearLoop() {
    this.loop = null;
    this.#notify();
  }

  get canSetBpm() {
    return !!this.beats && !this.speedFailed;
  }
  get detectedBpm() {
    return Math.round(this.beats?.bpm ?? 0);
  }
  get bpm() {
    return this.customBpm ?? this.detectedBpm;
  }
  get rate() {
    return this.customBpm === null || !this.beats ? 1 : this.customBpm / this.beats.bpm;
  }
  get minBpm() {
    return bpmRange(this.beats?.bpm ?? 0).min;
  }
  get maxBpm() {
    return bpmRange(this.beats?.bpm ?? 0).max;
  }
  setBpm(bpm: number | null) {
    const wanted = bpm === null ? null : Math.max(this.minBpm, Math.min(this.maxBpm, Math.round(bpm)));
    this.customBpm = wanted === this.detectedBpm ? null : wanted;
    this.#notify();
  }

  /** Changes the state as the real one would by itself, such as when loading ends. */
  become(state: Partial<Pick<FakeMixer, "status" | "playing" | "position" | "duration" | "beats" | "speedFailed">>) {
    act(() => {
      Object.assign(this, state);
      this.#notify();
    });
  }
  ready(duration = 100) {
    this.become({ status: { kind: "ready" }, duration, beats: BEATS });
  }

  get asMixer() {
    return this as unknown as Mixer;
  }
}
