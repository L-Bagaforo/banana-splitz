import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import busboy from "busboy";
import { ALLOWED_EXTENSIONS } from "@banana/shared";
import { isAllowedExtension, type AllowedExtension } from "./paths.ts";

export class UploadError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 415,
  ) {
    super(message);
  }
}

export interface ReceivedFile {
  /** Cleaned-up original filename, for display only. */
  originalName: string;
  ext: AllowedExtension;
  bytes: number;
}

/** Room for multipart boundaries and headers on top of the file itself. */
const MULTIPART_OVERHEAD = 64 * 1024;

/**
 * Stream the single `file` field of a multipart request to disk.
 * `destFor` maps the validated extension to the server-chosen path.
 */
export async function receiveSingleFile(
  req: Request,
  maxBytes: number,
  destFor: (ext: AllowedExtension) => string,
): Promise<ReceivedFile> {
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw new UploadError("Send the song as multipart/form-data with a `file` field.", 400);
  }
  const declared = Number(req.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes + MULTIPART_OVERHEAD) {
    throw new UploadError(tooLargeMessage(maxBytes), 413);
  }
  if (!req.body) throw new UploadError("The upload was empty.", 400);

  return new Promise<ReceivedFile>((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    let bb: busboy.Busboy;
    try {
      bb = busboy({
        headers: { "content-type": contentType },
        defParamCharset: "utf8",
        limits: { files: 1, fileSize: maxBytes, fields: 10, parts: 11 },
      });
    } catch {
      fail(new UploadError("The upload couldn't be read as multipart/form-data.", 400));
      return;
    }

    let fileWrite: Promise<ReceivedFile> | null = null;
    let rejection: UploadError | null = null;

    bb.on("file", (field, stream, info) => {
      if (field !== "file" || fileWrite || rejection) {
        stream.resume();
        return;
      }
      const originalName = cleanName(info.filename);
      const ext = extensionOf(originalName);
      if (!ext) {
        rejection = new UploadError(`Unsupported file type. Use ${ALLOWED_EXTENSIONS.join(", ")}.`, 415);
        stream.resume();
        return;
      }
      let bytes = 0;
      let truncated = false;
      stream.on("data", (chunk: Buffer) => (bytes += chunk.length));
      stream.on("limit", () => {
        truncated = true;
        stream.unpipe();
        stream.resume();
      });
      const out = createWriteStream(destFor(ext));
      fileWrite = pipeline(stream, out).then(() => {
        if (truncated) throw new UploadError(tooLargeMessage(maxBytes), 413);
        if (bytes === 0) throw new UploadError("The file is empty.", 400);
        return { originalName, ext, bytes };
      });
      // Avoid an unhandled rejection before "close" picks it up.
      fileWrite.catch(() => undefined);
    });

    bb.on("filesLimit", () => {
      rejection ??= new UploadError("Send one file at a time.", 400);
    });

    bb.on("error", (err) => fail(new UploadError(`The upload was interrupted: ${String(err)}`, 400)));

    bb.on("close", () => {
      if (rejection) return fail(rejection);
      if (!fileWrite) return fail(new UploadError("No file was sent. Use a `file` field.", 400));
      fileWrite.then((r) => {
        if (!settled) {
          settled = true;
          resolve(r);
        }
      }, fail);
    });

    const body = Readable.fromWeb(req.body as unknown as NodeWebReadableStream<Uint8Array>);
    body.on("error", (err) => fail(new UploadError(`The upload was interrupted: ${String(err)}`, 400)));
    body.pipe(bb);
  });
}

function tooLargeMessage(maxBytes: number): string {
  return `The file is larger than ${Math.round(maxBytes / (1024 * 1024))} MB.`;
}

/** Keep only a display-safe base name: no folders, no control characters, bounded length. */
export function cleanName(raw: string | undefined): string {
  const base = (raw ?? "").split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
  return cleaned || "untitled";
}

function extensionOf(name: string): AllowedExtension | null {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  return isAllowedExtension(ext) ? ext : null;
}
