import type { Job } from "@banana/shared";
import { useCallback, useEffect, useState } from "react";
import { isActive } from "./split";

/** Songs seen queued or separating in this tab, until their result has been on screen. */
export function useUnseen(jobs: Job[] | undefined) {
  const [unseen, setUnseen] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const active = jobs?.filter(isActive) ?? [];
    setUnseen((old) => (active.every((j) => old.has(j.id)) ? old : new Set([...old, ...active.map((j) => j.id)])));
  }, [jobs]);

  const markSeen = useCallback((ids: string[]) => {
    setUnseen((old) => (ids.some((id) => old.has(id)) ? new Set([...old].filter((id) => !ids.includes(id))) : old));
  }, []);

  return { unseen, markSeen };
}
