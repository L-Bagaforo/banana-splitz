// Runs in the audio worklet, before signalsmith-stretch registers its processor there.
// The package's own `schedule` forgets a pending change when the next one comes, as it does while the
// BPM is scrolled. This adds a real `semitones` AudioParam instead, which the browser schedules.
// It also sends a "tick" about every 23 ms, which unlike a timer isn't slowed down in a background tab.
const TICK_BLOCKS = 8;
const register = globalThis.registerProcessor;

globalThis.registerProcessor = (name, Processor) => {
  class WithPitchParam extends Processor {
    static parameterDescriptors = [{ name: "semitones", defaultValue: 0, automationRate: "k-rate" }];
    #silence = [new Float32Array(128), new Float32Array(128)];

    #blocks = 0;

    process(inputs, outputs, parameters) {
      if (++this.#blocks % TICK_BLOCKS === 0) this.port.postMessage(["tick"]);
      this.timeMap[0].semitones = parameters.semitones[0];
      // Browsers leave out the channels of a silent input, which the package would take for "no live input".
      return super.process([inputs[0]?.length ? inputs[0] : this.#silence], outputs, parameters);
    }
  }
  register(name, WithPitchParam);
};
