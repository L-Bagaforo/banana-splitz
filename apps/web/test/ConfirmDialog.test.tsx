// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { ConfirmDialog } from "../src/components/ConfirmDialog";
import { setUpDom } from "./dom";

setUpDom();

/** The box with an owner that closes it on Cancel, and once `onConfirm` is done. */
function open(onConfirm: () => Promise<void> = async () => {}) {
  const confirm = vi.fn(onConfirm);
  function Owner() {
    const [asking, setAsking] = useState(true);
    return (
      <ConfirmDialog
        open={asking}
        title="Delete “Song”?"
        busyLabel="Deleting…"
        onConfirm={async () => {
          await confirm();
          setAsking(false);
        }}
        onCancel={() => setAsking(false)}
      >
        This can’t be undone.
      </ConfirmDialog>
    );
  }
  render(<Owner />);
  return confirm;
}

const box = () => screen.getByRole("dialog");
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const isOpen = () => screen.queryByRole("dialog") !== null;
const click = (el: Element) => act(async () => void fireEvent.click(el));
/** What a browser sends for the Esc key while it lets the page decide. */
const pressEsc = () => {
  const asked = fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  if (asked) fireEvent(box(), new Event("cancel", { cancelable: true }));
};
const clickOutside = () => {
  fireEvent.pointerDown(box());
  fireEvent.click(box());
};

/** A promise to settle by hand. */
function pending() {
  let resolve = () => {};
  let reject = (_: Error) => {};
  const promise = new Promise<void>((yes, no) => ((resolve = yes), (reject = no)));
  return { promise, resolve, reject };
}

it("is named by its question, described by its text, and starts on Cancel", () => {
  open();
  expect(screen.getByRole("dialog", { name: "Delete “Song”?", description: "This can’t be undone." })).toBeTruthy();
  expect(document.activeElement).toBe(button("Cancel"));
});

it.each([
  ["Cancel", () => fireEvent.click(button("Cancel"))],
  ["Esc", pressEsc],
  ["a click outside", clickOutside],
  ["the browser itself", () => fireEvent(box(), new Event("close"))],
])("closes with %s, without confirming", (_, close) => {
  const confirm = open();
  close();
  expect(isOpen()).toBe(false);
  expect(confirm).not.toHaveBeenCalled();
});

it("stays open for a click inside, or a drag that ends outside", () => {
  open();
  fireEvent.pointerDown(screen.getByRole("heading"));
  fireEvent.click(screen.getByRole("heading"));
  expect(isOpen()).toBe(true);
  fireEvent.pointerDown(screen.getByRole("heading"));
  fireEvent.click(box());
  expect(isOpen()).toBe(true);
});

it("can't be closed or confirmed twice while busy, then closes when done", async () => {
  const work = pending();
  const confirm = open(() => work.promise);
  await click(button("Confirm"));
  expect(button("Deleting…").disabled).toBe(true);
  expect(button("Cancel").disabled).toBe(true);
  expect(document.activeElement).toBe(box());

  await click(button("Deleting…"));
  pressEsc();
  // The Esc that a browser doesn't announce with a key.
  fireEvent(box(), new Event("cancel", { cancelable: true }));
  clickOutside();
  expect(isOpen()).toBe(true);
  expect(confirm).toHaveBeenCalledTimes(1);

  await act(async () => work.resolve());
  expect(isOpen()).toBe(false);
});

it("stays open with the message after an error, and a retry can succeed", async () => {
  const first = pending();
  const second = pending();
  const tries = [first, second];
  const confirm = open(() => tries.shift()!.promise);
  await click(button("Confirm"));
  await act(async () => first.reject(new Error("Some files are in use.")));
  expect(screen.getByRole("alert").textContent).toBe("Some files are in use.");
  expect(document.activeElement).toBe(button("Confirm"));

  await click(button("Confirm"));
  expect(screen.queryByRole("alert")).toBeNull();
  await act(async () => second.resolve());
  expect(isOpen()).toBe(false);
  expect(confirm).toHaveBeenCalledTimes(2);
});

it("can be cancelled after an error", async () => {
  open(async () => Promise.reject(new Error("Some files are in use.")));
  await click(button("Confirm"));
  fireEvent.click(button("Cancel"));
  expect(isOpen()).toBe(false);
});
