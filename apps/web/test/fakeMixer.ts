import type { Beats, StemName } from "@banana/shared";
import { act } from "@testing-library/react";
import { vi } from "vitest";
import { isAudible } from "../src/lib/audible";
import { bpmRange } from "../src/lib/beatGrid";
import type { Mixer, MixerStatus } from "../src/lib/mixer";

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
  metronome = false;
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
  scrub = vi.fn();
  seek = vi.fn((seconds: number) => {
    this.position = Math.max(0, Math.min(this.duration, seconds));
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
    return isAudible(stem, this.muted, this.soloed);
  }
  toggleMetronome() {
    this.metronome = !this.metronome;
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
