import type { StemName } from "@banana/shared";
import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { fetchBeats, stemUrl } from "./api";
import { Mixer } from "./mixer";

/** Loads a song's stems while the component is on screen, and frees them when it goes away. */
export function useMixer(jobId: string, stems: readonly StemName[]): Mixer | null {
  const [mixer, setMixer] = useState<Mixer | null>(null);
  const names = stems.join(" ");
  // A layout effect, so the mixer is there before the first paint.
  useLayoutEffect(() => {
    const next = new Mixer(names.split(" ") as StemName[], (stem) => stemUrl(jobId, stem, "mp3"));
    setMixer(next);
    void next.load();
    void next.loadBeats((signal) => fetchBeats(jobId, signal));
    return () => next.dispose();
  }, [jobId, names]);
  return mixer;
}

/** Re-renders only when the selected value changes, so `select` must return a primitive or a stable object. */
export function useMixerValue<T>(mixer: Mixer, select: (mixer: Mixer) => T): T {
  return useSyncExternalStore(mixer.subscribe, () => select(mixer));
}
