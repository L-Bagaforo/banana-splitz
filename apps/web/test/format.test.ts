import type { Job } from "@banana/shared";
import { describe, expect, it } from "vitest";
import { countSongs, formatSpan, formatTenths, formatTime, modelName, precheckFile, songDetail, songTitle, splitMessage, statusText } from "../src/lib/format";

const MB = 1024 * 1024;

function job(over: Partial<Job>): Job {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    originalName: "Song.mp3",
    status: "queued",
    createdAt: "2026-12-22T10:00:00.000Z",
    updatedAt: "2026-12-22T10:00:00.000Z",
    durationSec: 159,
    stage: null,
    progress: null,
    error: null,
    stems: [],
    model: null,
    processingSec: null,
    timeSignature: null,
    ...over,
  };
}

it("formatTenths rounds to tenths, also up to the next minute", () => {
  expect([0, 42.13, 59.96, 125.5].map(formatTenths)).toEqual(["0:00.0", "0:42.1", "1:00.0", "2:05.5"]);
});

describe("precheckFile", () => {
  it("accepts the allowed types within the size limit", () => {
    for (const ext of ["mp3", "wav", "flac", "m4a", "ogg", "MP3"]) {
      expect(precheckFile({ name: `a.${ext}`, size: 5 * MB })).toBeNull();
    }
  });
  it("rejects other types with the API's message", () => {
    expect(precheckFile({ name: "notes.txt", size: 10 })).toBe("Unsupported file type. Use mp3, wav, flac, m4a, ogg.");
    expect(precheckFile({ name: "no-extension", size: 10 })).toMatch(/Unsupported/);
  });
  it("rejects files over 150 MB and empty files", () => {
    expect(precheckFile({ name: "a.wav", size: 150 * MB + 1 })).toBe("The file is larger than 150 MB.");
    expect(precheckFile({ name: "a.wav", size: 150 * MB })).toBeNull();
    expect(precheckFile({ name: "a.wav", size: 0 })).toBe("The file is empty.");
  });
});

describe("formatting", () => {
  it("formats times and spans", () => {
    expect(formatTime(159.9)).toBe("2:39");
    expect(formatTime(NaN)).toBe("0:00");
    expect(formatSpan(116)).toBe("1 min 56 s");
    expect(formatSpan(42)).toBe("42 s");
    expect(formatSpan(120.2)).toBe("2 min");
  });
  it("names songs, models and counts", () => {
    expect(songTitle("Racing Into The Night.mp3")).toBe("Racing Into The Night");
    expect(songTitle("a.b.flac")).toBe("a.b");
    expect(modelName("BS-Roformer-SW.ckpt")).toBe("BS-Roformer-SW");
    expect(modelName("htdemucs_6s.yaml")).toBe("htdemucs_6s");
    expect(countSongs(1)).toBe("one song");
    expect(countSongs(4)).toBe("four songs");
    expect(countSongs(20)).toBe("20 songs");
  });
  it("splits a message into a plain and a quiet half", () => {
    expect(splitMessage("The song is 11:00 long. The limit is 10:00.")).toEqual(["The song is 11:00 long.", "The limit is 10:00."]);
    expect(splitMessage("The file is larger than 150 MB.")).toEqual(["The file is larger than 150 MB.", ""]);
  });
});

describe("songDetail", () => {
  it("adds the stem count only to finished songs", () => {
    const stems: Job["stems"] = ["vocals", "drums", "bass", "guitar", "keys", "other"];
    expect(songDetail(job({ status: "done", durationSec: 239.4, stems }))).toBe("3:59 · six stems");
    for (const status of ["queued", "running", "failed"] as const) {
      expect(songDetail(job({ status, durationSec: 239.4 }))).toBe("3:59");
    }
  });
});

describe("statusText", () => {
  it("describes each state", () => {
    const running = job({ id: "00000000-0000-4000-8000-000000000001", status: "running", stage: "separating", progress: 0.424 });
    const q1 = job({ id: "00000000-0000-4000-8000-000000000002", createdAt: "2026-12-22T10:01:00.000Z" });
    const q2 = job({ id: "00000000-0000-4000-8000-000000000003", createdAt: "2026-12-22T10:02:00.000Z" });
    const all = [q2, q1, running];
    expect(statusText(running, all)).toBe("Separating · 42%");
    expect(statusText(q1, all)).toBe("Queued · next in line");
    expect(statusText(q2, all)).toBe("Queued · 2 in line");
    expect(statusText(job({ status: "running", stage: "guitar", progress: 0.5 }), all)).toBe("Refining the guitar · 50%");
    expect(statusText(job({ status: "running", stage: "beats" }), all)).toBe("Finding the beat");
    expect(statusText(job({ status: "running", stage: "previews" }), all)).toBe("Making previews");
    expect(statusText(job({ status: "done", processingSec: 116 }), all)).toBe("Done");
    expect(statusText(job({ status: "failed", error: "x" }), all)).toBe("Failed");
  });
});
