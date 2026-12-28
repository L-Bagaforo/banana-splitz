import { STEMS, type StemName } from "@banana/shared";
import { describe, expect, it } from "vitest";
import { isAudible } from "../src/lib/audible";

const heard = (muted: StemName[], soloed: StemName[]) => STEMS.filter((s) => isAudible(s, new Set(muted), new Set(soloed)));

describe("mute and solo", () => {
  it("plays everything when nothing is pressed", () => {
    expect(heard([], [])).toEqual([...STEMS]);
  });
  it("silences only the muted stems", () => {
    expect(heard(["vocals", "bass"], [])).toEqual(["drums", "guitar", "keys", "other"]);
  });
  it("plays only the soloed stems, one or several", () => {
    expect(heard([], ["drums"])).toEqual(["drums"]);
    expect(heard([], ["drums", "keys"])).toEqual(["drums", "keys"]);
  });
  it("lets mute win over solo", () => {
    expect(heard(["drums"], ["drums", "keys"])).toEqual(["keys"]);
    expect(heard(["drums"], ["drums"])).toEqual([]);
  });
});
