import SignalsmithStretch from "signalsmith-stretch";
// As plain files, so bundling can't change the code that the worklet runs.
import stretchUrl from "signalsmith-stretch?url";
import pitchParamUrl from "./pitchParam.js?url";

/** Length of the slices it works on. Longer is smoother for voices, shorter is sharper for drums. */
const BLOCK_MS = 80;
/** Seconds until loading counts as failed, so a broken corrector can't hold up the song. */
const TIMEOUT = 5;

/** Undoes the change of pitch that comes with playing at another speed. */
export type PitchCorrector = {
  node: AudioNode;
  /** Seconds from a sound going in to it coming out. */
  delay: number;
  /** From `at`, on the audio clock, sound that goes in is taken to play at `rate`. */
  setRate(rate: number, at: number): void;
  /** `listener` runs about every 23 ms while the audio clock does, also in a background tab. */
  onTick(listener: () => void): void;
  /** `listener` runs if it breaks later on; it is silent from then on. */
  onError(listener: () => void): void;
};

export async function loadPitchCorrector(ctx: BaseAudioContext): Promise<PitchCorrector> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("The pitch corrector took too long to load.")), TIMEOUT * 1000);
  });
  try {
    return await Promise.race([create(ctx), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function create(ctx: BaseAudioContext): Promise<PitchCorrector> {
  await ctx.audioWorklet.addModule(pitchParamUrl);
  await ctx.audioWorklet.addModule(stretchUrl);
  const node = await SignalsmithStretch(ctx, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 2,
    channelCountMode: "explicit",
  });
  await node.configure({ blockMs: BLOCK_MS, intervalMs: BLOCK_MS / 4, splitComputation: true });
  // 0 moves every frequency by the same factor. The default would leave the treble out of place.
  await node.schedule({ active: true, tonalityHz: 0 });
  const delay = await node.latency();
  const semitones = node.parameters.get("semitones")!;
  return {
    node,
    delay,
    setRate(rate, at) {
      // A slice is corrected once its middle is in, half a slice after the sound itself.
      const due = at + BLOCK_MS / 2000;
      semitones.cancelScheduledValues(due);
      semitones.setValueAtTime(-12 * Math.log2(rate), due);
    },
    onTick: (listener) => node.port.addEventListener("message", (e) => e.data[0] === "tick" && listener()),
    onError: (listener) => node.addEventListener("processorerror", listener),
  };
}
