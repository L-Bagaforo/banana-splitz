import type { StemName } from "@banana/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Mixer } from "../src/lib/mixer";

const STEMS: StemName[] = ["vocals", "drums", "bass"];

/** Just enough of the Web Audio API to see what gets scheduled, with a clock the test moves by hand. */
class FakeContext {
  currentTime = 0;
  destination = {};
  closed = false;
  sources: { startedAt: number; from: number; stoppedAt: number | null; onended: (() => void) | null }[] = [];
  gains: { gain: { setTargetAtTime: ReturnType<typeof vi.fn> } }[] = [];
  resume = async () => {};
  close = async () => {
    this.closed = true;
  };
  decodeAudioData = async () => ({ duration: 100, length: 100, sampleRate: 1, numberOfChannels: 1, getChannelData: () => new Float32Array(100) });
  createGain() {
    const node = {
      gain: { value: 1, setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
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
  clicks: { at: number; pitch: number; cancelled: boolean; silenced: boolean }[] = [];
  cues: { endsAt: number; onended: (() => void) | null }[] = [];
  createOscillator() {
    const click = { at: -1, pitch: 0, cancelled: false, silenced: false };
    let fade: ReturnType<FakeContext["createGain"]>;
    this.clicks.push(click);
    return {
      onended: null,
      frequency: {
        set value(hz: number) {
          click.pitch = hz;
        },
      },
      connect: (to: typeof fade) => (fade = to),
      start: (at: number) => (click.at = at),
      stop: (at: number) => {
        if (at <= click.at) click.cancelled = true;
        else if (at < click.at + 0.05) click.silenced = fade.gain.setTargetAtTime.mock.lastCall?.[0] === 0;
      },
    };
  }
  createConstantSource() {
    const cue = { endsAt: 0, onended: null, connect: () => {}, disconnect: () => {}, start: () => {}, stop: (at: number) => (cue.endsAt = at) };
    this.cues.push(cue);
    return cue;
  }
  /** Moves the clock on, ending the silent cues on the way as a browser would. */
  advance(seconds: number) {
    const until = this.currentTime + seconds;
    for (;;) {
      const next = this.cues.filter((c) => c.endsAt <= until).sort((a, b) => a.endsAt - b.endsAt)[0];
      if (!next) break;
      this.cues.splice(this.cues.indexOf(next), 1);
      this.currentTime = Math.max(this.currentTime, next.endsAt);
      next.onended?.();
    }
    this.currentTime = until;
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
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("fetch", async (url: string) => {
    fetched.push(url);
    return broken.has(url) ? new Response("", { status: 404 }) : new Response("mp3");
  });
});
afterEach(() => vi.unstubAllGlobals());

const make = () => new Mixer(STEMS, (stem) => stem, ctx as unknown as AudioContext);
async function ready() {
  const mixer = make();
  await mixer.load();
  return mixer;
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
