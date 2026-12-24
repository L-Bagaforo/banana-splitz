import type { StemName } from "@banana/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Mixer } from "../src/lib/mixer";

const STEMS: StemName[] = ["vocals", "drums", "bass"];

/** Just enough of the Web Audio API to see what gets scheduled, with a clock the test moves by hand. */
class FakeContext {
  currentTime = 0;
  sampleRate = 44100;
  destination = {};
  closed = false;
  sources: { startedAt: number; from: number; rates: { at: number; rate: number }[]; stoppedAt: number | null; onended: (() => void) | null }[] = [];
  gains: { gain: { setTargetAtTime: ReturnType<typeof vi.fn> } }[] = [];
  resume = async () => {};
  close = async () => {
    this.closed = true;
  };
  decodeAudioData = async () => ({ duration: 100, length: 100, sampleRate: 1, numberOfChannels: 1, getChannelData: () => new Float32Array(100) });
  createGain() {
    const node = {
      /** The tone that plays into it, if any. */
      pitch: 0,
      gain: {
        value: 1,
        setTargetAtTime: vi.fn((value: number, at: number) => {
          // Closing the volume of the clicks silences the one that sounds.
          if (value === 0) for (const c of this.clicks) if (node === this.gains[STEMS.length] && c.at < at && at < c.at + 0.05) c.silenced = true;
        }),
        cancelScheduledValues: vi.fn((from: number) => {
          for (const c of this.clicks) if (node.pitch === c.pitch && c.at >= from) c.cancelled = true;
        }),
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn((_: number, at: number) => this.clicks.push({ at: at - 0.001, pitch: node.pitch, cancelled: false, silenced: false })),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: (to: unknown) => to,
      disconnect: () => {},
    };
    this.gains.push(node);
    return node;
  }
  createBufferSource() {
    const source = {
      buffer: null,
      startedAt: -1,
      from: -1,
      rates: [] as { at: number; rate: number }[],
      playbackRate: {
        set value(rate: number) {
          source.rates = [{ at: -Infinity, rate }];
        },
        setValueAtTime: (rate: number, at: number) => source.rates.push({ at, rate }),
      },
      stoppedAt: null as number | null,
      onended: null as (() => void) | null,
      connect: (to: unknown) => to,
      start(at: number, from: number) {
        source.startedAt = at;
        source.from = from;
      },
      stop(at: number) {
        source.stoppedAt = at;
      },
    };
    this.sources.push(source);
    return source;
  }
  createDelay() {
    return { delayTime: { value: 0 }, connect: (to: unknown) => to };
  }
  /** Each time that the volume of a tone opened. */
  clicks: { at: number; pitch: number; cancelled: boolean; silenced: boolean }[] = [];
  cues: { endsAt: number; onended: (() => void) | null }[] = [];
  createOscillator() {
    const tone = { frequency: { value: 0 }, start: () => {}, connect: (to: { pitch: number }) => Object.assign(to, { pitch: tone.frequency.value }) };
    return tone;
  }
  createConstantSource() {
    const cue = { endsAt: 0, onended: null, connect: () => {}, disconnect: () => {}, start: () => {}, stop: (at: number) => (cue.endsAt = at) };
    this.cues.push(cue);
    return cue;
  }
  /** Set by a pitch corrector that gives ticks. */
  tick: (() => void) | null = null;
  #nextTick = 0;
  /** Moves the clock on, giving the ticks and ending the silent cues on the way as a browser would. */
  advance(seconds: number) {
    const until = this.currentTime + seconds;
    while (this.tick && this.#nextTick <= until) {
      this.#endCues(this.#nextTick);
      this.currentTime = Math.max(this.currentTime, this.#nextTick);
      this.tick();
      this.#nextTick += 0.0232;
    }
    this.#endCues(until);
    this.currentTime = until;
  }
  #endCues(until: number) {
    for (;;) {
      const next = this.cues.filter((c) => c.endsAt <= until).sort((a, b) => a.endsAt - b.endsAt)[0];
      if (!next) break;
      this.cues.splice(this.cues.indexOf(next), 1);
      this.currentTime = Math.max(this.currentTime, next.endsAt);
      next.onended?.();
    }
  }
  /** Times of the clicks that were heard or will be. */
  get heard() {
    return this.clicks.filter((c) => !c.cancelled).map((c) => Number(c.at.toFixed(6)));
  }
  /** Sources nobody has stopped. */
  get live() {
    return this.sources.filter((s) => s.stoppedAt === null);
  }
}

let ctx: FakeContext;
let broken: Set<string>;
let fetched: string[];

beforeEach(() => {
  ctx = new FakeContext();
  broken = new Set();
  fetched = [];
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return broken.has(url) ? new Response("", { status: 404 }) : new Response("mp3");
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const make = () => new Mixer(STEMS, (stem) => stem, ctx as unknown as AudioContext, () => Promise.reject(new Error("no corrector")));
async function ready() {
  const mixer = make();
  await mixer.load();
  return mixer;
}

const DELAY = 0.1;
const setRate = vi.fn();
let breakCorrector: () => void;
/** A mixer whose pitch corrector loads. Without one, as in `make`, there is no delay and no change of speed. */
async function correctable() {
  setRate.mockClear();
  const mixer = new Mixer(STEMS, (stem) => stem, ctx as unknown as AudioContext, async () => ({
    node: ctx.createGain() as unknown as AudioNode,
    delay: DELAY,
    setRate,
    onTick: (listener) => (ctx.tick = listener),
    onError: (listener) => (breakCorrector = listener),
  }));
  await mixer.load();
  return mixer;
}

/** The song position a listener hears at `time`, worked out from what the sources were told, as a browser plays it. */
function heardAt(time: number): number {
  const played = ctx.live.map((s) => {
    const until = time - DELAY;
    // Rates change only at the start of a block of 128 samples.
    const steps = s.rates.map(({ at, rate }) => ({ rate, at: Math.max(s.startedAt, (Math.ceil((at * 44100) / 128) * 128) / 44100) }));
    return steps.reduce((sum, { at, rate }, i) => sum + Math.max(0, Math.min(until, steps[i + 1]?.at ?? Infinity) - at) * rate, s.from);
  });
  expect(new Set(played).size).toBe(1);
  return played[0]!;
}

/** Every stem is playing, from the same place, since the same moment. */
function expectInSync(from: number) {
  expect(ctx.live).toHaveLength(STEMS.length);
  expect(new Set(ctx.live.map((s) => s.startedAt)).size).toBe(1);
  for (const s of ctx.live) expect(s.from).toBeCloseTo(from, 6);
}

describe("Mixer playback", () => {
  it("keeps the stems in sync through repeated seeking and pausing", async () => {
    const mixer = await ready();
    await mixer.play();
    expectInSync(0);
    for (let i = 1; i <= 20; i++) {
      ctx.currentTime += 0.7;
      mixer.seek(i * 4);
      expectInSync(i * 4);
      ctx.currentTime += 1.02; // 0.02 s until the sound starts, then 1 s of it
      mixer.pause();
      expect(ctx.live).toHaveLength(0);
      expect(mixer.position).toBeCloseTo(i * 4 + 1, 6);
      ctx.currentTime += 3;
      await mixer.play();
      expectInSync(i * 4 + 1);
    }
  });

  it("seeks while paused without starting the sound, and stays inside the song", async () => {
    const mixer = await ready();
    mixer.seek(42);
    expect(mixer.position).toBe(42);
    expect(ctx.sources).toHaveLength(0);
    mixer.seek(500);
    expect(mixer.position).toBe(100);
    mixer.seek(-5);
    expect(mixer.position).toBe(0);
  });

  it("shows a drag without moving the sound until it ends", async () => {
    const mixer = await ready();
    await mixer.play();
    ctx.currentTime = 5.02;
    mixer.scrub(60);
    expect(mixer.position).toBe(60);
    expectInSync(0);
    mixer.scrub(null);
    expect(mixer.position).toBeCloseTo(5, 6);
    mixer.scrub(70);
    mixer.seek(70);
    expectInSync(70);
  });

  it("does not start when paused before the audio is ready to play", async () => {
    const mixer = await ready();
    const starting = mixer.play();
    mixer.pause();
    await starting;
    expect(ctx.sources).toHaveLength(0);
  });

  it("stops at the end, then plays from the start", async () => {
    const mixer = await ready();
    await mixer.play();
    ctx.currentTime = 101;
    for (const s of ctx.sources) s.onended?.();
    expect(mixer.playing).toBe(false);
    expect(mixer.position).toBe(100);
    ctx.sources = [];
    await mixer.play();
    expectInSync(0);
  });

  it("ignores the end of a run that a seek has replaced", async () => {
    const mixer = await ready();
    await mixer.play();
    const old = [...ctx.sources];
    mixer.seek(10);
    for (const s of old) s.onended?.();
    expect(mixer.playing).toBe(true);
    expectInSync(10);
  });
});

describe("Mixer mute and solo", () => {
  it("changes the volumes without restarting the song", async () => {
    const mixer = await ready();
    await mixer.play();
    const playing = [...ctx.sources];
    // The mixer makes one volume per stem, in order, before anything else.
    const volumes = () => ctx.gains.slice(0, STEMS.length).map((g) => g.gain.setTargetAtTime.mock.lastCall?.[0]);
    mixer.toggleSolo("drums");
    mixer.toggleSolo("bass");
    expect(volumes()).toEqual([0, 1, 1]);
    mixer.toggleMute("drums");
    expect(volumes()).toEqual([0, 0, 1]);
    mixer.toggleSolo("drums");
    mixer.toggleSolo("bass");
    expect(volumes()).toEqual([1, 0, 1]);
    expect(ctx.live).toEqual(playing);
    expect(ctx.sources).toHaveLength(STEMS.length);
  });
});

describe("Mixer metronome", () => {
  // One beat per second but uneven, as in a real song, with a downbeat every four.
  const beats = Array.from({ length: 100 }, (_, i) => i + (i % 2 ? 0.51 : 0.5));
  const downbeats = beats.filter((_, i) => i % 4 === 0);
  const LEAD = 0.02;

  async function withBeats() {
    const mixer = await ready();
    await mixer.loadBeats(async () => ({ bpm: 60, beats, downbeats }));
    return mixer;
  }

  it("is off at first", async () => {
    const mixer = await withBeats();
    await mixer.play();
    ctx.advance(3);
    expect(ctx.clicks).toHaveLength(0);
  });

  it("clicks on each beat from the middle of the song, higher on downbeats", async () => {
    const mixer = await withBeats();
    mixer.toggleMetronome();
    mixer.seek(10.2);
    await mixer.play();
    ctx.advance(3);
    // Beats 10.5, 11.51 and 12.5.
    expect(ctx.heard).toEqual([0.3 + LEAD, 1.31 + LEAD, 2.3 + LEAD].map((t) => Number(t.toFixed(6))));
    const [plain, , downbeat] = ctx.clicks;
    expect(downbeat!.pitch).toBeGreaterThan(plain!.pitch);
  });

  it("schedules only a moment ahead", async () => {
    const mixer = await withBeats();
    mixer.toggleMetronome();
    await mixer.play();
    ctx.advance(0.3);
    expect(ctx.clicks).toHaveLength(0);
    ctx.advance(0.15);
    expect(ctx.clicks).toHaveLength(1);
  });

  it("clicks on a beat it starts exactly on", async () => {
    const mixer = await withBeats();
    mixer.toggleMetronome();
    mixer.seek(20.5);
    await mixer.play();
    expect(ctx.heard).toEqual([LEAD]);
  });

  it("drops the pending click on a seek and goes on from the next beat, without doubles", async () => {
    const mixer = await withBeats();
    mixer.toggleMetronome();
    await mixer.play();
    ctx.advance(0.45);
    expect(ctx.heard).toEqual([0.52]);
    mixer.seek(50);
    mixer.seek(50);
    expect(ctx.heard).toEqual([]);
    ctx.advance(2);
    expect(ctx.heard).toEqual([0.97, 1.98]);
  });

  it("goes quiet when paused, even in the middle of a click", async () => {
    const mixer = await withBeats();
    mixer.toggleMetronome();
    await mixer.play();
    ctx.advance(0.53);
    mixer.pause();
    ctx.advance(5);
    expect(ctx.clicks).toHaveLength(1);
    expect(ctx.clicks[0]!.silenced).toBe(true);
    expect(ctx.cues).toHaveLength(0);
  });

  it("turns off at once and back on at the next beat, without restarting the stems", async () => {
    const mixer = await withBeats();
    await mixer.play();
    const playing = [...ctx.sources];
    mixer.toggleMetronome();
    ctx.advance(0.45);
    mixer.toggleMetronome();
    expect(ctx.heard).toEqual([]);
    ctx.advance(2);
    expect(ctx.clicks).toHaveLength(1);
    mixer.toggleMetronome();
    mixer.toggleMetronome();
    mixer.toggleMetronome();
    ctx.advance(0.5);
    expect(ctx.heard).toEqual([2.52]);
    expect(ctx.sources).toEqual(playing);
  });

  it("leaves out beats that passed while the page was frozen", async () => {
    const mixer = await withBeats();
    mixer.toggleMetronome();
    await mixer.play();
    ctx.currentTime = 5.2;
    ctx.advance(0.5);
    expect(ctx.heard).toEqual([5.53]);
  });

  it("stops at the end of the song, and with the player", async () => {
    const mixer = await withBeats();
    mixer.toggleMetronome();
    mixer.seek(98);
    await mixer.play();
    ctx.advance(2.02);
    expect(ctx.heard).toEqual([0.52, 1.53]);
    for (const s of ctx.sources) s.onended?.();
    ctx.advance(5);
    expect(ctx.clicks).toHaveLength(2);
    expect(ctx.cues).toHaveLength(0);

    await mixer.play();
    ctx.advance(0.45);
    expect(ctx.heard).toHaveLength(3);
    mixer.dispose();
    ctx.advance(5);
    expect(ctx.heard).toHaveLength(2);
    expect(ctx.cues).toHaveLength(0);
  });

  describe("with a changed tempo", () => {
    async function atTempo(bpm: number | null, exact = 60) {
      const mixer = await correctable();
      await mixer.loadBeats(async () => ({ bpm: exact, beats, downbeats }));
      mixer.toggleMetronome();
      mixer.setBpm(bpm);
      return mixer;
    }
    /** Every click so far was heard on a beat, and no beat from `first` to `last` was missed or doubled. */
    const expectOnBeats = (first: number, last: number) => {
      const wanted = beats.filter((b) => b >= first && b <= last);
      const heard = ctx.heard.map(heardAt).filter((p) => p <= last + 0.01);
      expect(heard).toHaveLength(wanted.length);
      heard.forEach((p, i) => expect(p).toBeCloseTo(wanted[i]!, 4));
    };

    it.each([
      [30, 0.5],
      [null, 1],
      [90, 1.5],
    ])("plays the song and its beats at %s BPM", async (bpm, rate) => {
      const mixer = await atTempo(bpm);
      expect(mixer.rate).toBe(rate);
      mixer.seek(8.2);
      await mixer.play();
      ctx.advance(LEAD + DELAY);
      expect(mixer.position).toBeCloseTo(8.2, 6);
      ctx.advance(10);
      expect(mixer.position).toBeCloseTo(8.2 + 10 * rate, 6);
      expect(mixer.position).toBeCloseTo(heardAt(ctx.currentTime), 6);
      expectOnBeats(8.2, mixer.position);
      expect(ctx.clicks[0]!.pitch).toBeGreaterThan(ctx.clicks[1]!.pitch); // 8.5 is a downbeat.
      expect(ctx.heard[1]! - ctx.heard[0]!).toBeCloseTo(1.01 / rate, 4);
    });

    it("takes the rate from the exact tempo, not the rounded one", async () => {
      const mixer = await atTempo(80, 125.4);
      expect(mixer.detectedBpm).toBe(125);
      expect(mixer.rate).toBe(80 / 125.4);
    });

    it("changes mid-play without a restart, once the change is heard", async () => {
      const mixer = await atTempo(null);
      await mixer.play();
      ctx.advance(5);
      const before = mixer.position;
      mixer.setBpm(90);
      expect(mixer.position).toBe(before);
      ctx.advance(0.1);
      expect(mixer.position).toBeCloseTo(before + 0.1, 6);
      ctx.advance(5);
      expect(mixer.position).toBeCloseTo(heardAt(ctx.currentTime), 6);
      expect(mixer.position).toBeGreaterThan(before + 7.5);
      expect(ctx.sources).toHaveLength(STEMS.length);
      expectOnBeats(0, mixer.position);
      const [rate, at] = setRate.mock.lastCall!;
      expect(rate).toBe(1.5);
      expect(at).toBeCloseTo(ctx.live[0]!.rates.at(-1)!.at, 4);
    });

    it("stays on the beats while the tempo is scrolled up and down, without doubles or gaps", async () => {
      const mixer = await atTempo(null);
      await mixer.play();
      for (let i = 0; i < 1200; i++) {
        mixer.setBpm(mixer.bpm + (i % 120 < 30 || i % 120 >= 90 ? 1 : -1));
        ctx.advance(0.043);
        expect(mixer.position).toBeCloseTo(heardAt(ctx.currentTime), 6);
      }
      expect(mixer.position).toBeGreaterThan(40);
      expectOnBeats(0, mixer.position);
      expect(ctx.clicks.some((c) => c.cancelled)).toBe(false);
      expect(ctx.sources).toHaveLength(STEMS.length);
    });

    it("keeps the position through pausing and seeking, even right after a change", async () => {
      const mixer = await atTempo(45);
      await mixer.play();
      ctx.advance(4);
      mixer.setBpm(80);
      ctx.advance(0.05);
      const heard = heardAt(ctx.currentTime);
      mixer.pause();
      expect(mixer.position).toBeCloseTo(heard, 6);
      ctx.advance(3);
      expect(mixer.position).toBeCloseTo(heard, 6);
      await mixer.play();
      expectInSync(heard);
      mixer.seek(50);
      expectInSync(50);
      ctx.advance(LEAD + DELAY + 3);
      expect(mixer.position).toBeCloseTo(50 + 4, 6);
      expect(mixer.position).toBeCloseTo(heardAt(ctx.currentTime), 6);
    });

    it("ends once the last moment is heard", async () => {
      const mixer = await atTempo(90);
      mixer.seek(97);
      await mixer.play();
      ctx.advance(LEAD + 2);
      for (const s of ctx.sources) s.onended?.();
      expect(mixer.playing).toBe(true);
      expect(mixer.position).toBeCloseTo(97 + 1.9 * 1.5, 6);
      ctx.advance(DELAY + 0.001);
      expect(mixer.playing).toBe(false);
      expect(mixer.position).toBe(100);
      expect(ctx.heard).toHaveLength(3);
      expect(ctx.cues.filter((c) => c.endsAt > ctx.currentTime + 0.03)).toHaveLength(0);
    });

    it("goes back to the song's own speed on reset, or at the detected tempo", async () => {
      const mixer = await atTempo(null);
      await mixer.play();
      for (const back of [null, 60, 60.4]) {
        mixer.setBpm(75);
        expect(mixer.customBpm).toBe(75);
        ctx.advance(1);
        mixer.setBpm(back);
        expect(mixer.customBpm).toBeNull();
        expect(mixer.bpm).toBe(60);
        expect(mixer.rate).toBe(1);
        ctx.advance(1);
      }
      expect(setRate.mock.lastCall![0]).toBe(1);
      expectOnBeats(0, mixer.position);
    });

    it("stays between 50 and 150%, and works with the metronome off", async () => {
      const mixer = await atTempo(null);
      mixer.toggleMetronome();
      await mixer.play();
      mixer.setBpm(5);
      expect([mixer.bpm, mixer.minBpm]).toEqual([30, 30]);
      mixer.setBpm(999);
      expect([mixer.bpm, mixer.maxBpm]).toEqual([90, 90]);
      ctx.advance(2);
      expect(mixer.position).toBeGreaterThan(2.5);
      expect(mixer.metronome).toBe(false);
      expect(ctx.clicks).toHaveLength(0);
    });

    it("does nothing without beats", async () => {
      const mixer = await correctable();
      await mixer.loadBeats(async () => null);
      mixer.setBpm(100);
      expect(mixer.canSetBpm).toBe(false);
      expect(mixer.customBpm).toBeNull();
    });

    it("plays at the song's own speed when the corrector doesn't load, or breaks", async () => {
      const without = await withBeats();
      expect(without.status.kind).toBe("ready");
      expect(without.speedFailed).toBe(true);
      without.setBpm(80);
      expect(without.rate).toBe(1);
      await without.play();
      expectInSync(0);

      ctx = new FakeContext();
      const mixer = await atTempo(80);
      expect(mixer.canSetBpm).toBe(true);
      breakCorrector();
      expect(mixer.rate).toBe(1);
      expect(mixer.canSetBpm).toBe(false);
      expect(mixer.speedFailed).toBe(true);
      // The metronome goes on without the corrector's ticks.
      ctx.tick = null;
      await mixer.play();
      ctx.advance(3);
      expect(ctx.heard).toHaveLength(3);
    });

    it("ends no sounds and connects no nodes while playing, because Chrome then skips a moment of the corrector", async () => {
      const mixer = await atTempo(80);
      await mixer.play();
      const ending = vi.spyOn(ctx, "createConstantSource");
      const connecting = vi.spyOn(ctx, "createGain");
      ctx.advance(10);
      expect(ctx.heard.length).toBeGreaterThan(10);
      expect(ending).not.toHaveBeenCalled();
      expect(connecting).not.toHaveBeenCalled();
    });
  });

  it("keeps clicking when every stem is muted", async () => {
    const mixer = await withBeats();
    const volume = ctx.gains[STEMS.length]!.gain.setTargetAtTime;
    mixer.toggleMetronome();
    for (const stem of STEMS) mixer.toggleMute(stem);
    await mixer.play();
    ctx.advance(1);
    expect(ctx.heard).toEqual([0.52]);
    expect(volume).not.toHaveBeenCalled();
  });

  it("plays the stems without beats, whether they are missing, broken or slow", async () => {
    const mixer = await ready();
    void mixer.loadBeats(() => new Promise(() => {}));
    expect(mixer.beats).toBeUndefined();
    mixer.toggleMetronome();
    await mixer.play();
    expectInSync(0);
    await mixer.loadBeats(async () => null);
    expect(mixer.beats).toBeNull();
    await mixer.loadBeats(async () => Promise.reject(new Error("offline")));
    expect(mixer.beats).toBeNull();
    mixer.toggleMetronome();
    expect(mixer.metronome).toBe(false);
    expect(mixer.status.kind).toBe("ready");
  });
});

describe("Mixer loading", () => {
  it("names the stem that failed and fetches only that one again", async () => {
    broken.add("drums");
    const mixer = await ready();
    expect(mixer.status).toEqual({ kind: "failed", message: expect.stringContaining("Couldn’t load Drums.") });
    await mixer.play();
    expect(ctx.sources).toHaveLength(0);

    broken.clear();
    fetched = [];
    await mixer.load();
    expect(fetched).toEqual(["drums"]);
    expect(mixer.status.kind).toBe("ready");
  });

  it("also fetches the beats again if that failed", async () => {
    broken.add("drums");
    const mixer = await ready();
    const beats = { bpm: 60, beats: [1, 2], downbeats: [1] };
    const fetchBeats = vi.fn(async () => beats).mockRejectedValueOnce(new Error("offline"));
    await mixer.loadBeats(fetchBeats);

    broken.clear();
    await mixer.load();
    expect(mixer.beats).toEqual(beats);
    expect(fetchBeats).toHaveBeenCalledTimes(2);
  });

  it("doesn't ask again for the beats of a song that has none", async () => {
    broken.add("drums");
    const mixer = await ready();
    const fetchBeats = vi.fn(async () => null);
    await mixer.loadBeats(fetchBeats);

    broken.clear();
    await mixer.load();
    expect(mixer.beats).toBeNull();
    expect(fetchBeats).toHaveBeenCalledTimes(1);
  });

  it("stops the sound and closes the audio when disposed", async () => {
    const mixer = await ready();
    await mixer.play();
    mixer.dispose();
    expect(ctx.live).toHaveLength(0);
    expect(ctx.closed).toBe(true);
  });

  it("stays quiet when disposed while loading", async () => {
    const mixer = make();
    const loading = mixer.load();
    mixer.dispose();
    await loading;
    expect(mixer.status.kind).toBe("loading");
  });
});
