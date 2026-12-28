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
      gain: { value: 1, setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() },
      connect: (to: unknown) => to,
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
