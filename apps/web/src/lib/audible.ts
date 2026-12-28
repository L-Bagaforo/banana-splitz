import type { StemName } from "@banana/shared";

/** Whether a stem is heard: with any solo on, only soloed stems are, and mute wins over solo. */
export function isAudible(stem: StemName, muted: ReadonlySet<StemName>, soloed: ReadonlySet<StemName>): boolean {
  return !muted.has(stem) && (soloed.size === 0 || soloed.has(stem));
}
