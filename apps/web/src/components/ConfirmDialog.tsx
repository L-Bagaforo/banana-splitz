import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

type Props = {
  open: boolean;
  title: string;
  children: ReactNode;
  /** The Confirm button's text while `onConfirm` is under way. */
  busyLabel: string;
  /** The box closes when the owner sets `open` to false. If this rejects, it stays open and shows the message. */
  onConfirm: () => Promise<void>;
  onCancel: () => void;
};

/**
 * A small question in the middle of the screen, over a faded page that can't be used or scrolled meanwhile.
 * Keep it mounted while closed, so it can fade out.
 */
export function ConfirmDialog({ open, title, children, busyLabel, onConfirm, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const pressedOutside = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const box = dialog.current!;
    setBusy(false);
    setError(null);
    const unlock = lockScroll();
    box.showModal();
    return () => {
      box.close();
      unlock();
    };
  }, [open]);

  // Starts on Cancel. Disabled buttons can't have the focus, so the box itself has it while busy; after an error, Confirm.
  useLayoutEffect(() => {
    if (!open) return;
    if (busy) dialog.current?.focus();
    else (error ? confirmButton : cancelButton).current?.focus();
  }, [open, busy, error]);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const isOutside = (target: EventTarget) => target === dialog.current;

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      aria-busy={busy}
      className="confirm m-auto w-[min(460px,100vw-44px)] max-w-none bg-bg text-ink outline-none"
      onKeyDown={(e) => {
        if (e.key === "Escape" && busy) e.preventDefault();
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      // The browser may close it without asking first.
      onClose={() => open && onCancel()}
      // Only a click that also started outside, not a text selection dragged out of the box.
      onPointerDown={(e) => (pressedOutside.current = isOutside(e.target))}
      onClick={(e) => {
        if (isOutside(e.target) && pressedOutside.current && !busy) onCancel();
      }}
    >
      {/* Fills the dialog, so a click on the dialog itself is one outside the box. */}
      <div className="grid gap-4 border border-ink/40 p-7 max-sm:p-5.5">
        <h2 id={`${id}-title`} className="font-serif text-[26px] leading-tight wrap-anywhere">
          {title}
        </h2>
        <p id={`${id}-text`} className="text-[15px] leading-relaxed text-ink/62">
          {children}
        </p>
        {error && (
          <p role="alert" className="border-t border-ink/18 pt-4 font-serif text-[17px] leading-snug wrap-anywhere italic">
            {error}
          </p>
        )}
        <div className="mt-3 flex flex-wrap justify-end gap-3">
          <Button ref={cancelButton} variant="outline" size="md" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button ref={confirmButton} variant="outline" size="md" disabled={busy} className="disabled:opacity-62" onClick={() => void confirm()}>
            {busy ? busyLabel : "Confirm"}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

/** Stops the page from scrolling. Padding takes the place of the scrollbar; `scrollbar-gutter` would change the size of `vw`. */
function lockScroll(): () => void {
  const { style, clientWidth } = document.documentElement;
  style.paddingRight = `${window.innerWidth - clientWidth}px`;
  style.overflow = "hidden";
  return () => {
    style.paddingRight = "";
    style.overflow = "";
  };
}
