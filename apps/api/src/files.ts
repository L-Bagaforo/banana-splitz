import { createReadStream, promises as fs } from "node:fs";
import { Readable } from "node:stream";

/**
 * Stream a file as a Response, with single-range support so the browser's
 * audio player can seek. Only call this with paths built by JobPaths.
 */
export async function fileResponse(
  req: Request,
  file: string,
  contentType: string,
  downloadName?: string,
): Promise<Response> {
  const { size } = await fs.stat(file);
  const headers = new Headers({
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  });
  if (downloadName) headers.set("Content-Disposition", contentDisposition(downloadName));

  const range = req.headers.get("range");
  if (range) {
    const parsed = parseRange(range, size);
    if (!parsed) {
      headers.set("Content-Range", `bytes */${size}`);
      return new Response(null, { status: 416, headers });
    }
    const { start, end } = parsed;
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(toWeb(file, start, end), { status: 206, headers });
  }

  headers.set("Content-Length", String(size));
  return new Response(size === 0 ? null : toWeb(file, 0, size - 1), { status: 200, headers });
}

function toWeb(file: string, start: number, end: number): ReadableStream<Uint8Array> {
  return Readable.toWeb(createReadStream(file, { start, end })) as unknown as ReadableStream<Uint8Array>;
}

export function parseRange(header: string, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || size === 0) return null;
  const [, a = "", b = ""] = m;
  let start: number;
  let end: number;
  if (a === "" && b === "") return null;
  if (a === "") {
    // Suffix range: the last N bytes.
    const n = Number(b);
    if (n === 0) return null;
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === "" ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (start > end || start >= size) return null;
  return { start, end };
}

function contentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(name)}`;
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}
