/** The package has no types; these are the parts used here. */
declare module "signalsmith-stretch" {
  export type StretchNode = AudioWorkletNode & {
    configure(config: { blockMs: number; intervalMs: number; splitComputation: boolean }): Promise<void>;
    schedule(change: { active: boolean; tonalityHz: number }): Promise<unknown>;
    /** In seconds, for live input. */
    latency(): Promise<number>;
  };
  export default function SignalsmithStretch(ctx: BaseAudioContext, options?: AudioWorkletNodeOptions): Promise<StretchNode>;
}
