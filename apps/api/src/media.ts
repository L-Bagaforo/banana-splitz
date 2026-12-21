import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** ffmpeg/ffprobe are always started with an argument array, never through a shell. */
const EXEC_OPTS = { windowsHide: true, maxBuffer: 16 * 1024 * 1024 } as const;

export class MediaError extends Error {}

export interface ProbeResult {
  durationSec: number;
}

interface FfprobeOutput {
  streams?: Array<{ codec_type?: string; duration?: string }>;
  format?: { duration?: string };
}

export async function probeAudio(file: string): Promise<ProbeResult> {
  let out: FfprobeOutput;
  try {
    const { stdout } = await run(
      "ffprobe",
      ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file],
      EXEC_OPTS,
    );
    out = JSON.parse(stdout) as FfprobeOutput;
  } catch {
    throw new MediaError("This file isn't audio that can be read. Try an mp3, wav, flac, m4a or ogg file.");
  }
  const audio = (out.streams ?? []).find((s) => s.codec_type === "audio");
  if (!audio) throw new MediaError("This file has no audio track.");
  const durationSec = Number(out.format?.duration ?? audio.duration);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new MediaError("Couldn't tell how long this audio is, so it can't be processed.");
  }
  return { durationSec };
}

/** Decode the first audio track to 44.1 kHz stereo 16-bit WAV. */
export async function convertToWav(src: string, dst: string): Promise<void> {
  try {
    await run(
      "ffmpeg",
      ["-nostdin", "-v", "error", "-y", "-i", src, "-map", "0:a:0", "-vn", "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", dst],
      EXEC_OPTS,
    );
  } catch (err) {
    throw new MediaError(`Couldn't decode the audio: ${firstLine(err)}`);
  }
}

export async function makeMp3Preview(srcWav: string, dstMp3: string): Promise<void> {
  try {
    await run(
      "ffmpeg",
      ["-nostdin", "-v", "error", "-y", "-i", srcWav, "-vn", "-c:a", "libmp3lame", "-b:a", "192k", dstMp3],
      EXEC_OPTS,
    );
  } catch (err) {
    throw new MediaError(`Couldn't make the MP3 preview: ${firstLine(err)}`);
  }
}

/** First line of `<tool> -version`, or throws if the tool can't be started. */
export async function toolVersion(tool: "ffmpeg" | "ffprobe"): Promise<string> {
  const { stdout } = await run(tool, ["-version"], EXEC_OPTS);
  return stdout.split(/\r?\n/)[0] ?? tool;
}

function firstLine(err: unknown): string {
  const stderr = (err as { stderr?: string }).stderr;
  const text = (stderr && stderr.trim()) || (err instanceof Error ? err.message : String(err));
  return text.split(/\r?\n/)[0] ?? "unknown error";
}
