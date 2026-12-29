import { act, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

let wide = true;
const onWidth = new Set<() => void>();
/** Makes the window wide (the default) or narrower than 1024 px. */
export function setWide(value: boolean) {
  wide = value;
  act(() => onWidth.forEach((listener) => listener()));
}

/** Stands in for the browser APIs that jsdom lacks. Call once at the top of a test file that renders components. */
export function setUpDom() {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    window.scrollTo = () => {};
    wide = true;
    onWidth.clear();
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
        return query.includes("width") && wide;
      },
      addEventListener: (_: string, listener: () => void) => onWidth.add(listener),
      removeEventListener: (_: string, listener: () => void) => onWidth.delete(listener),
    }));
    HTMLCanvasElement.prototype.getContext = () => null;

    const box = HTMLDialogElement.prototype;
    box.showModal = function () {
      this.open = true;
    };
    box.close = function () {
      if (!this.open) return;
      this.open = false;
      queueMicrotask(() => this.dispatchEvent(new Event("close")));
    };

    const captured = new Map<Element, number>();
    const el = Element.prototype;
    el.setPointerCapture = function (id) {
      captured.set(this, id);
    };
    el.hasPointerCapture = function (id) {
      return captured.get(this) === id;
    };
    el.releasePointerCapture = function () {
      captured.delete(this);
    };
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}
