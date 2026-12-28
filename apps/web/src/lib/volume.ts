/** The metronome starts below full, so it can also be made louder against a loud song. */
export const DEFAULT_CLICK_VOLUME = 0.7;

/** The gain for a volume from 0 to 1. Squared, because loudness isn't heard evenly: half way then sounds about half as loud. */
export const gainOf = (volume: number) => volume * volume;

export const clampVolume = (volume: number) => Math.max(0, Math.min(1, volume));
