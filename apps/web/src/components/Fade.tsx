import { useEffect, useRef, useState, type ReactNode } from "react";

/** Each half of a fade, in ms. Keep in step with `.fade` in index.css. */
const HALF = 125;

type Props = { id: string; children: ReactNode; onSwap?: () => void };

/** When `id` changes, the old content fades out before the new content fades in. */
export function Fade({ id, children, onSwap }: Props) {
  const [shown, setShown] = useState(id);
  const old = useRef(children);
  const leaving = id !== shown;

  useEffect(() => {
    if (!leaving) old.current = children;
  });

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => {
      setShown(id);
      onSwap?.();
    }, HALF);
    return () => clearTimeout(timer);
  }, [id, leaving, onSwap]);

  return (
    <div key={shown} className="fade has-data-full-height:h-full" data-leaving={leaving}>
      {leaving ? old.current : children}
    </div>
  );
}
