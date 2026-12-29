// @vitest-environment jsdom
import { STEM_LABELS, STEMS, type Job } from "@banana/shared";
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Stems } from "../src/components/Stems";
import { renderWithClient } from "./client";
import { setUpDom } from "./dom";
import { FakeMixer } from "./fakeMixer";
import { job } from "./jobs";

vi.mock("@/lib/mixer", async () => ({ Mixer: (await import("./fakeMixer")).FakeMixer }));
setUpDom();
beforeEach(() => void (FakeMixer.made = []));

const SONG: Job = job("a", { originalName: "Song.mp3" });

function show() {
  const view = renderWithClient(<Stems job={SONG} />);
  return { ...view, mixer: FakeMixer.made[0]! };
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const pressed = (name: string) => button(name).getAttribute("aria-pressed");
const wave = (label = "Vocals") => screen.getByRole("slider", { name: `Seek, ${label}` });

describe("Stems loading", () => {
  it("counts the loaded stems, and can't play yet", () => {
    const { mixer } = show();
    expect(screen.getByRole("status").textContent).toBe("Loading stems · 0 of 6");
    mixer.become({ status: { kind: "loading", loaded: 4 } });
    expect(screen.getByRole("status").textContent).toBe("Loading stems · 4 of 6");
    expect(button("Play").disabled).toBe(true);
    expect(wave().getAttribute("aria-disabled")).toBe("true");
    expect(wave().tabIndex).toBe(-1);
  });

  it("shows what failed, and Try again loads again", () => {
    const { mixer } = show();
    mixer.become({ status: { kind: "failed", message: "Couldn’t load Bass. Try again." } });
    expect(screen.getByRole("alert").textContent).toBe("Couldn’t load Bass. Try again.");
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    mixer.load.mockClear();
    fireEvent.click(button("Try again"));
    expect(mixer.load).toHaveBeenCalledTimes(1);
    mixer.ready();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(button("Play").disabled).toBe(false);
  });

  it("frees the audio when the song is closed", () => {
    const { mixer, unmount } = show();
    expect(mixer.dispose).not.toHaveBeenCalled();
    unmount();
    expect(mixer.dispose).toHaveBeenCalledTimes(1);
  });
});

describe("Stems layout", () => {
  it("has only the song's title as the heading", () => {
    show();
    expect(screen.getByRole("heading").textContent).toBe("Song");
  });

  it("names each stem without a number, with its mute and solo right after the name", () => {
    show();
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(STEMS.map((stem) => `${STEM_LABELS[stem]}MS`));
    const mute = button("Mute Vocals");
    expect(mute.compareDocumentPosition(wave())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe("Play button", () => {
  it("turns into Pause while playing, and back at the end", () => {
    const { mixer } = show();
    mixer.ready(100);
    fireEvent.click(button("Play"));
    expect(mixer.playing).toBe(true);
    fireEvent.click(button("Pause"));
    expect(mixer.playing).toBe(false);
    fireEvent.click(button("Play"));
    mixer.become({ playing: false, position: 100 });
    expect(button("Play")).toBeTruthy();
  });

  it("shows the time next to it", () => {
    const { mixer } = show();
    mixer.ready(100);
    mixer.become({ position: 61.9 });
    expect(button("Play").parentElement!.textContent).toContain("1:01 / 1:40");
  });
});

describe("Time signature", () => {
  it("is shown next to the BPM, from the song's beats", () => {
    const { mixer } = show();
    mixer.ready();
    const label = () => screen.getByRole("combobox", { name: "Time signature" }).parentElement!.querySelector("[aria-hidden]")!.textContent;
    mixer.become({ beats: { bpm: 120, beats: Array.from({ length: 13 }, (_, i) => i / 2), downbeats: [0, 2, 4, 6] } });
    expect(label()).toBe("4/4");
    mixer.become({ beats: null });
    expect(label()).toBe("–/–");
  });

  it("goes to the metronome too, when the song opens and when it is corrected", () => {
    const { mixer, rerender } = show();
    expect(mixer.setTimeSignature.mock.lastCall).toEqual([null]);
    rerender(<Stems job={{ ...SONG, timeSignature: "6/8" }} />);
    expect(mixer.setTimeSignature.mock.lastCall).toEqual(["6/8"]);
    expect(FakeMixer.made).toHaveLength(1);
  });
});

describe("Mute and solo", () => {
  it("show their own state, apart from each other and from other stems", () => {
    const { mixer } = show();
    mixer.ready();
    fireEvent.click(button("Mute Bass"));
    expect(pressed("Mute Bass")).toBe("true");
    expect(pressed("Solo Bass")).toBe("false");
    expect(pressed("Mute Drums")).toBe("false");
    fireEvent.click(button("Solo Bass"));
    fireEvent.click(button("Solo Drums"));
    expect([pressed("Mute Bass"), pressed("Solo Bass"), pressed("Solo Drums")]).toEqual(["true", "true", "true"]);
    // Silenced by the solos, but not muted.
    expect(pressed("Mute Vocals")).toBe("false");
    fireEvent.click(button("Mute Bass"));
    expect([pressed("Mute Bass"), pressed("Solo Bass")]).toEqual(["false", "true"]);
  });
});

describe("Stem volume", () => {
  const volume = (label: string) => screen.getByRole<HTMLInputElement>("slider", { name: `${label} volume` });

  it("has a slider per stem that starts at 100%, and changes only its own stem", () => {
    const { mixer } = show();
    for (const stem of STEMS) expect(volume(STEM_LABELS[stem]).value).toBe("100");
    fireEvent.change(volume("Bass"), { target: { value: "40" } });
    expect(mixer.volumeOf("bass")).toBe(0.4);
    expect(volume("Bass").value).toBe("40");
    expect(volume("Bass").getAttribute("aria-valuetext")).toBe("40%");
    expect(volume("Drums").value).toBe("100");
    expect(pressed("Mute Bass")).toBe("false");
  });
});

describe("Waveform", () => {
  /** Every waveform is 200 px wide and starts at 50 px. */
  const at = (clientX: number) => ({ pointerId: 1, button: 0, clientX });
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(50, 0, 200, 50));
  });

  it("goes to where it is clicked", () => {
    const { mixer } = show();
    mixer.ready(100);
    fireEvent.pointerDown(wave(), at(100));
    expect(mixer.seek).not.toHaveBeenCalled();
    // A hand is never quite still.
    fireEvent.pointerMove(wave(), at(103));
    fireEvent.pointerUp(wave(), at(100));
    expect(mixer.seek.mock.calls).toEqual([[25]]);
    expect(mixer.loop).toBeNull();
    expect(wave("Drums").getAttribute("aria-valuetext")).toBe("0:25 of 1:40");
  });

  /** Beats every 5 s, so 10 px apart. */
  const withBeats = () => {
    const { mixer } = show();
    mixer.ready(100);
    mixer.become({ beats: { bpm: 12, beats: Array.from({ length: 20 }, (_, i) => i * 5), downbeats: [0] } });
    return mixer;
  };
  const drag = (from: number, to: number) => {
    fireEvent.pointerDown(wave(), at(from));
    fireEvent.pointerMove(wave(), at(to));
    fireEvent.pointerUp(wave(), at(to));
  };
  const loopText = () => screen.getByRole("group", { name: "Loop" }).textContent;

  it("loops what is dragged over, snapped to the beats, once the drag ends", () => {
    const mixer = withBeats();
    expect(loopText()).toBe("Drag a wave to loop");
    fireEvent.pointerDown(wave(), at(101));
    fireEvent.pointerMove(wave(), at(152));
    expect(loopText()).toBe("0:25.00:50.05 beats");
    expect(mixer.loop).toBeNull();
    fireEvent.pointerMove(wave(), at(82));
    expect(mixer.selection).toEqual({ start: 15, end: 25 });
    fireEvent.pointerUp(wave(), at(82));
    expect(mixer.loop).toEqual({ start: 15, end: 25 });
    expect(loopText()).toBe("0:15.00:25.02 beats");
    expect(mixer.position).toBe(15);
    expect(mixer.seek).not.toHaveBeenCalled();
  });

  it("stays a drag when the pointer comes back to where it started", () => {
    const mixer = withBeats();
    fireEvent.pointerDown(wave(), at(101));
    fireEvent.pointerMove(wave(), at(152));
    fireEvent.pointerUp(wave(), at(101));
    expect(mixer.seek).not.toHaveBeenCalled();
    expect(mixer.loop).toEqual({ start: 25, end: 30 });
  });

  it("keeps the loop when clicked inside it, and ends it when clicked outside", () => {
    const mixer = withBeats();
    drag(100, 150);
    drag(120, 120);
    expect(mixer.position).toBe(35);
    expect(mixer.loop).not.toBeNull();
    drag(200, 200);
    expect(mixer.position).toBe(75);
    expect(mixer.loop).toBeNull();
    expect(loopText()).toBe("Drag a wave to loop");
  });

  it("stays in the loop with the keys, and removes it with Escape", () => {
    const mixer = withBeats();
    drag(100, 150);
    for (const [key, to] of [["ArrowRight", 30], ["PageDown", 25], ["PageUp", 25], ["End", 25], ["Home", 25]] as const) {
      fireEvent.keyDown(wave(), { key });
      expect(mixer.position).toBe(to);
    }
    expect(mixer.loop).not.toBeNull();
    fireEvent.keyDown(wave(), { key: "Escape" });
    expect(mixer.loop).toBeNull();
  });

  it("drops a drag on Escape, or when the browser takes it over, and keeps the old loop", () => {
    const mixer = withBeats();
    drag(100, 150);
    const { loop } = mixer;
    for (const end of [() => fireEvent.keyDown(wave(), { key: "Escape" }), () => fireEvent.pointerCancel(wave(), at(220))]) {
      fireEvent.pointerDown(wave(), at(170));
      fireEvent.pointerMove(wave(), at(220));
      expect(mixer.selection).not.toBeNull();
      end();
      fireEvent.pointerMove(wave(), at(230));
      fireEvent.pointerUp(wave(), at(230));
      expect(mixer.selection).toBeNull();
      expect(mixer.loop).toBe(loop);
    }
    expect(mixer.seek).not.toHaveBeenCalled();
  });

  it("moves the loop when that is dragged, either way, and shows it can be grabbed", () => {
    const mixer = withBeats();
    drag(100, 150);
    const move = (to: number) => fireEvent.pointerMove(wave(), at(to));
    move(200);
    expect(wave().style.cursor).toBe("");
    move(130);
    expect(wave().style.cursor).toBe("grab");
    fireEvent.pointerDown(wave(), at(130));
    move(151);
    expect(wave().style.cursor).toBe("grabbing");
    expect(loopText()).toBe("0:35.01:00.05 beats");
    expect(mixer.loop).toEqual({ start: 25, end: 50 });
    fireEvent.pointerUp(wave(), at(151));
    expect(mixer.loop).toEqual({ start: 35, end: 60 });
    expect(wave().style.cursor).toBe("grab");
    drag(130, 90);
    expect(mixer.loop).toEqual({ start: 15, end: 40 });
    expect(mixer.seek).not.toHaveBeenCalled();
    // Started next to it, a drag still makes a new one.
    drag(200, 220);
    expect(mixer.loop).toEqual({ start: 75, end: 85 });
  });

  it("can grab a loop that is too narrow to hit, and drops the move on Escape", () => {
    const { mixer } = show();
    mixer.ready(100);
    mixer.become({ beats: { bpm: 120, beats: Array.from({ length: 200 }, (_, i) => i / 2), downbeats: [0] } });
    drag(100, 104); // 25 to 27 s, 4 px wide.
    fireEvent.pointerDown(wave(), at(107));
    fireEvent.pointerMove(wave(), at(127));
    expect(mixer.selection).toEqual({ start: 35, end: 37 });
    fireEvent.keyDown(wave(), { key: "Escape" });
    fireEvent.pointerUp(wave(), at(127));
    expect(mixer.loop).toEqual({ start: 25, end: 27 });
  });

  it("has buttons that move the whole loop by a beat", () => {
    const mixer = withBeats();
    drag(100, 150);
    fireEvent.click(button("Move the loop later"), { detail: 0 });
    expect(mixer.loop).toEqual({ start: 30, end: 55 });
    fireEvent.click(button("Move the loop earlier"), { detail: 0 });
    fireEvent.click(button("Move the loop earlier"), { detail: 0 });
    expect(mixer.loop).toEqual({ start: 20, end: 45 });
  });

  it("has buttons that move each end by a beat, and one that removes the loop", () => {
    const mixer = withBeats();
    drag(100, 150);
    const step = (name: string) => fireEvent.click(button(name), { detail: 0 });
    step("Start the loop earlier");
    step("End the loop later");
    expect(mixer.loop).toEqual({ start: 20, end: 55 });
    step("Start the loop later");
    step("End the loop earlier");
    expect(mixer.loop).toEqual({ start: 25, end: 50 });
    fireEvent.click(button("Remove the loop"), { detail: 0 });
    expect(mixer.loop).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "Loop" }));
  });

  it("shows the length in seconds for a song without beats", () => {
    const { mixer } = show();
    mixer.ready(100);
    mixer.become({ beats: null });
    drag(101, 121);
    expect(loopText()).toBe("0:25.50:35.510.0 s");
  });

  it("ignores moving without a press, and other buttons", () => {
    const mixer = withBeats();
    fireEvent.pointerMove(wave(), at(150));
    fireEvent.pointerDown(wave(), { ...at(150), button: 2 });
    fireEvent.pointerMove(wave(), at(200));
    fireEvent.pointerUp(wave(), at(200));
    expect(mixer.selection).toBeNull();
    expect(mixer.loop).toBeNull();
    expect(mixer.seek).not.toHaveBeenCalled();
  });

  it("does nothing when clicked before the song has loaded", () => {
    const { mixer } = show();
    drag(150, 150);
    drag(100, 150);
    expect(mixer.seek).not.toHaveBeenCalled();
    expect(mixer.loop).toBeNull();
  });

  it.each([
    ["ArrowRight", 55],
    ["ArrowUp", 55],
    ["ArrowLeft", 45],
    ["ArrowDown", 45],
    ["PageUp", 80],
    ["PageDown", 20],
    ["Home", 0],
    ["End", 100],
  ])("goes with %s from 50 to %i s", (key, to) => {
    const { mixer } = show();
    mixer.ready(100);
    mixer.become({ position: 50 });
    // False: the page doesn't scroll as well.
    expect(fireEvent.keyDown(wave(), { key })).toBe(false);
    expect(mixer.position).toBe(to);
    expect(wave().getAttribute("aria-valuenow")).toBe(String(to));
  });

  it("leaves shortcuts and other keys to the browser", () => {
    const { mixer } = show();
    mixer.ready(100);
    expect(fireEvent.keyDown(wave(), { key: "ArrowLeft", altKey: true })).toBe(true);
    expect(fireEvent.keyDown(wave(), { key: "Tab" })).toBe(true);
    expect(mixer.seek).not.toHaveBeenCalled();
  });
});

describe("Download link", () => {
  it("points to the WAV of each stem", () => {
    show();
    for (const stem of STEMS) {
      const link = screen.getByRole("link", { name: `Download ${STEM_LABELS[stem]} as WAV` });
      expect(link.getAttribute("href")).toBe(`/jobs/${SONG.id}/stems/${stem}.wav`);
      expect(link.hasAttribute("download")).toBe(true);
    }
  });
});
