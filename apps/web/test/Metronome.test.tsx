// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Metronome } from "../src/components/Metronome";
import { renderWithClient } from "./client";
import { setUpDom } from "./dom";
import { BEATS, FakeMixer } from "./fakeMixer";
import { job } from "./jobs";

setUpDom();

function show(beats: FakeMixer["beats"] = BEATS) {
  const mixer = new FakeMixer(["vocals"]);
  mixer.beats = beats;
  renderWithClient(<Metronome mixer={mixer.asMixer} job={job("a")} />);
  return mixer;
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const arrow = () => button("Adjust the BPM");
const field = () => screen.getByRole<HTMLInputElement>("spinbutton", { name: "Song BPM" });
/** `inert` hides the − and + from everyone while closed; jsdom doesn't know it. */
const shut = () => button("Raise the BPM").closest("[inert]") !== null;
const press = (name: string) => fireEvent.pointerDown(button(name), { pointerId: 1, button: 0 });
/** The browser ends the capture on release, then sends a click with a detail of 1. */
const release = (name: string) => {
  fireEvent.lostPointerCapture(button(name), { pointerId: 1 });
  fireEvent.click(button(name), { detail: 1 });
};
const type = (text: string) => {
  act(() => field().focus());
  fireEvent.change(field(), { target: { value: text } });
};

describe("Metronome button", () => {
  it("is disabled with a note when the song has no beats", () => {
    show(null);
    expect(button("Metronome").disabled).toBe(true);
    expect(arrow().disabled).toBe(true);
    expect(screen.getByText("No beat found")).toBeTruthy();
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });

  it("is disabled without the note while the beats still load", () => {
    const mixer = show();
    mixer.become({ beats: undefined });
    expect(button("Metronome").disabled).toBe(true);
    expect(screen.queryByText("No beat found")).toBeNull();
  });

  it("shows whether it is on", () => {
    show();
    expect(button("Metronome").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button("Metronome"));
    expect(button("Metronome").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("Metronome"));
    expect(button("Metronome").getAttribute("aria-pressed")).toBe("false");
  });

  it("still works when the speed can't be changed, and says why", () => {
    const mixer = show();
    mixer.become({ speedFailed: true });
    expect(screen.getByRole("status").textContent).toContain("Can’t change speed.");
    expect(arrow().disabled).toBe(true);
    expect(field().disabled).toBe(true);
    expect(button("Metronome").disabled).toBe(false);
  });
});

describe("Metronome volume", () => {
  const volume = () => screen.getByRole<HTMLInputElement>("slider", { name: "Metronome volume" });

  it("can be changed whether it is on or off", () => {
    const mixer = show();
    expect(volume().value).toBe(String(Math.round(mixer.metronomeVolume * 100)));
    fireEvent.change(volume(), { target: { value: "30" } });
    expect(mixer.metronomeVolume).toBe(0.3);
    expect(mixer.metronome).toBe(false);
    fireEvent.click(button("Metronome"));
    fireEvent.change(volume(), { target: { value: "90" } });
    expect(mixer.metronomeVolume).toBe(0.9);
    expect(volume().value).toBe("90");
  });

  it("is disabled when the song has no beats", () => {
    show(null);
    expect(volume().disabled).toBe(true);
  });
});

describe("Metronome − and +", () => {
  it("are opened and closed by the arrow", () => {
    show();
    expect(arrow().getAttribute("aria-expanded")).toBe("false");
    expect(shut()).toBe(true);
    fireEvent.click(arrow());
    expect(arrow().getAttribute("aria-expanded")).toBe("true");
    expect(shut()).toBe(false);
    fireEvent.click(arrow());
    expect(shut()).toBe(true);
  });

  it("step once per click", () => {
    show();
    press("Raise the BPM");
    release("Raise the BPM");
    expect(field().value).toBe("121");
    press("Lower the BPM");
    release("Lower the BPM");
    press("Lower the BPM");
    release("Lower the BPM");
    expect(field().value).toBe("119");
  });

  it("step once from the keyboard, whose click has no pointer", () => {
    show();
    fireEvent.click(button("Raise the BPM"), { detail: 0 });
    expect(field().value).toBe("121");
  });

  it("ignore the right mouse button", () => {
    show();
    fireEvent.pointerDown(button("Raise the BPM"), { pointerId: 1, button: 2 });
    expect(field().value).toBe("120");
  });

  it("keep stepping while held, and stop on release", () => {
    vi.useFakeTimers();
    show();
    press("Raise the BPM");
    act(() => void vi.advanceTimersByTime(399));
    expect(field().value).toBe("121");
    act(() => void vi.advanceTimersByTime(1 + 60 * 3));
    expect(field().value).toBe("125");
    release("Raise the BPM");
    act(() => void vi.advanceTimersByTime(2000));
    expect(field().value).toBe("125");
  });

  it("stop at 50 and 150% of the detected BPM", () => {
    vi.useFakeTimers();
    show();
    press("Raise the BPM");
    act(() => void vi.advanceTimersByTime(10_000));
    release("Raise the BPM");
    expect(field().value).toBe("180");
    expect(screen.getByText("150%")).toBeTruthy();
    press("Lower the BPM");
    act(() => void vi.advanceTimersByTime(20_000));
    release("Lower the BPM");
    expect(field().value).toBe("60");
    expect(screen.getByText("50%")).toBeTruthy();
  });
});

describe("Metronome − and + while the BPM field is in use", () => {
  /** A mouse press reaches the button before it takes the focus from the field. */
  const clickFromField = (name: string) => {
    press(name);
    act(() => field().blur());
    release(name);
  };

  it.each([
    ["Raise the BPM", "121"],
    ["Lower the BPM", "119"],
  ])("%s steps when nothing was typed", (name, bpm) => {
    show();
    act(() => field().focus());
    clickFromField(name);
    expect(field().value).toBe(bpm);
  });

  it.each([
    ["Raise the BPM", "101"],
    ["Lower the BPM", "99"],
  ])("%s steps from what was typed", (name, bpm) => {
    show();
    type("100");
    clickFromField(name);
    expect(field().value).toBe(bpm);
  });
});

describe("Song BPM field", () => {
  it("tells assistive tech the value, the speed and the limits", () => {
    show();
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    expect(field().getAttribute("aria-valuenow")).toBe("121");
    expect(field().getAttribute("aria-valuetext")).toBe("121, 101% speed");
    expect(field().getAttribute("aria-valuemin")).toBe("60");
    expect(field().getAttribute("aria-valuemax")).toBe("180");
  });

  it("steps with the up and down keys, also from what is being typed", () => {
    show();
    act(() => field().focus());
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    expect(field().value).toBe("121");
    type("90");
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(field().value).toBe("89");
  });

  it("applies what was typed on Enter, not before", () => {
    const mixer = show();
    type("90");
    expect(mixer.bpm).toBe(120);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(mixer.bpm).toBe(90);
    expect(field().value).toBe("90");
    expect(document.activeElement).not.toBe(field());
    expect(screen.getByText("75%")).toBeTruthy();
  });

  it("applies what was typed when the field is left", () => {
    const mixer = show();
    type("100");
    act(() => field().blur());
    expect(mixer.bpm).toBe(100);
  });

  it("drops what was typed on Esc", () => {
    const mixer = show();
    type("90");
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(mixer.bpm).toBe(120);
    expect(field().value).toBe("120");
  });

  it("takes only digits, and keeps the BPM when left empty", () => {
    const mixer = show();
    type("1a0.5");
    expect(field().value).toBe("105");
    type("");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(mixer.bpm).toBe(120);
    expect(field().value).toBe("120");
  });

  it.each([
    ["999", "180"],
    ["1", "60"],
    ["0", "60"],
  ])("moves a typed %s to the limit of %s", (typed, limit) => {
    show();
    type(typed);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(field().value).toBe(limit);
  });

  it("steps with the mouse wheel without scrolling the page", () => {
    show();
    const wheel = (deltaY: number, ctrlKey = false) => fireEvent.wheel(field(), { deltaY, ctrlKey });
    expect(wheel(-100)).toBe(false);
    expect(field().value).toBe("121");
    // Zooming the page isn't for the field.
    expect(wheel(-100, true)).toBe(true);
    expect(field().value).toBe("121");
  });
});

describe("Reset button", () => {
  it("goes back to the detected BPM, and shows only while it is changed", () => {
    const mixer = show();
    const reset = () => button("Reset to the detected 120 BPM");
    expect(reset().className).toContain("invisible");
    type("90");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(reset().className).not.toContain("invisible");
    fireEvent.click(reset(), { detail: 1 });
    expect(mixer.customBpm).toBeNull();
    expect(field().value).toBe("120");
    expect(screen.getByText("100%")).toBeTruthy();
    expect(reset().className).toContain("invisible");
  });

  it("gives the focus to the field when used from the keyboard", () => {
    show();
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    fireEvent.click(button("Reset to the detected 120 BPM"), { detail: 0 });
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe("120");
  });
});
