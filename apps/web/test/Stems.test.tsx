// @vitest-environment jsdom
import { STEM_LABELS, STEMS, type Job } from "@banana/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Stems } from "../src/components/Stems";
import { setUpDom } from "./dom";
import { FakeMixer } from "./fakeMixer";
import { job } from "./jobs";

vi.mock("@/lib/mixer", async () => ({ Mixer: (await import("./fakeMixer")).FakeMixer }));
setUpDom();
beforeEach(() => void (FakeMixer.made = []));

const SONG: Job = job("a", { originalName: "Song.mp3" });

function show() {
  const view = render(<Stems job={SONG} />);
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
    expect(mixer.scrub).toHaveBeenLastCalledWith(25);
    expect(mixer.seek).not.toHaveBeenCalled();
    fireEvent.pointerUp(wave(), at(100));
    expect(mixer.seek).toHaveBeenCalledWith(25);
    expect(wave("Drums").getAttribute("aria-valuetext")).toBe("0:25 of 1:40");
  });

  it("follows a drag, and moves the song once at its end", () => {
    const { mixer } = show();
    mixer.ready(100);
    fireEvent.pointerDown(wave(), at(100));
    fireEvent.pointerMove(wave(), at(150));
    fireEvent.pointerMove(wave(), at(200));
    expect(mixer.scrub.mock.calls.map(([to]) => to)).toEqual([25, 50, 75]);
    fireEvent.pointerUp(wave(), at(210));
    expect(mixer.seek.mock.calls).toEqual([[80]]);
  });

  it("ignores moving without a press, other buttons, and a drag the browser takes over", () => {
    const { mixer } = show();
    mixer.ready(100);
    fireEvent.pointerMove(wave(), at(150));
    fireEvent.pointerDown(wave(), { ...at(150), button: 2 });
    expect(mixer.scrub).not.toHaveBeenCalled();
    fireEvent.pointerDown(wave(), at(150));
    fireEvent.pointerCancel(wave(), at(150));
    expect(mixer.scrub).toHaveBeenLastCalledWith(null);
    expect(mixer.seek).not.toHaveBeenCalled();
  });

  it("does nothing when clicked before the song has loaded", () => {
    const { mixer } = show();
    fireEvent.pointerDown(wave(), at(150));
    expect(mixer.scrub).not.toHaveBeenCalled();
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
