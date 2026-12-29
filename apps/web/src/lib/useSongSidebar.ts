import { useState, useSyncExternalStore } from "react";

/** From this width on, the sidebar is next to the workspace instead of over it. The same as Tailwind's `lg`. */
const WIDE = "(min-width: 64rem)";
const KEY = "banana.songs";

function subscribe(listener: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Without storage, such as when the browser blocks it, the sidebar just isn't remembered. */
function remembered(): boolean {
  try {
    return localStorage.getItem(KEY) !== "hidden";
  } catch {
    return true;
  }
}
function remember(open: boolean) {
  try {
    localStorage.setItem(KEY, open ? "shown" : "hidden");
  } catch {}
}

/**
 * Whether the Library's song list is shown. A wide window remembers it, a narrow one starts without it.
 * `needed` shows it in any window, such as while it is all there is to see. It can still be hidden after that.
 */
export function useSongSidebar(needed: boolean) {
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches);
  const [open, setOpen] = useState(() => needed || (wide && remembered()));
  const [last, setLast] = useState({ wide, needed });
  if (last.wide !== wide || last.needed !== needed) {
    setLast({ wide, needed });
    if (needed) setOpen(true);
    else if (last.wide !== wide) setOpen(wide && remembered());
  }

  const show = (next: boolean) => {
    setOpen(next);
    if (wide) remember(next);
  };
  return { open, wide, show };
}
