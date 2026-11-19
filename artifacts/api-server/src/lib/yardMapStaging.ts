import { PassThrough, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";

export const yardMapMaxBytes = 10 * 1024 * 1024;
export const yardMapGrantMs = 15 * 60_000;
export const yardMapUploadTimeoutMs = 60_000;
export const yardMapStagingDir = "yard-map-staging";
export const yardMapStagingPath = /^\/objects\/yard-map-staging\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export class YardMapUploadError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function streamYardMapUpload(
  req: Request,
  res: Response,
  size: number,
  contentType: string,
  expiresAt: Date,
  write: (body: Transform, signal: AbortSignal) => Promise<void>,
) {
  if (!Number.isSafeInteger(size) || size < 1 || size > yardMapMaxBytes) {
    throw new YardMapUploadError(413, "Choose an image up to 10 MB");
  }
  const length = req.get("content-length");
  if (length !== undefined && Number(length) > size) {
    throw new YardMapUploadError(413, "The upload exceeds the selected image size");
  }
  if ((length !== undefined && Number(length) !== size) || req.get("content-type") !== contentType ||
      (req.get("content-encoding") ?? "identity") !== "identity") {
    throw new YardMapUploadError(400, "The upload does not match the selected image");
  }

  const remaining = expiresAt.getTime() - Date.now();
  if (remaining <= 0) throw new YardMapUploadError(404, "Map upload not found or expired");
  const deadline = AbortSignal.timeout(Math.min(remaining, yardMapUploadTimeoutMs));
  const disconnect = new AbortController();
  const onClose = () => disconnect.abort();
  res.once("close", onClose);
  const signal = AbortSignal.any([deadline, disconnect.signal]);
  // Do not put IncomingMessage itself into pipeline(): destroying it on a
  // limit error would close the socket before Express can send a 413.
  const input = new PassThrough();
  let received = 0;
  const bounded = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      if (received > size) callback(new YardMapUploadError(413, "The upload exceeds the selected image size"));
      else callback(null, chunk);
    },
    flush(callback) {
      if (received !== size) callback(new YardMapUploadError(400, "The upload does not match the selected image"));
      else callback();
    },
  });
  try {
    const transfer = pipeline(input, bounded, { signal });
    req.pipe(input);
    await Promise.all([transfer, write(bounded, signal)]);
  } catch (error) {
    if (deadline.aborted) throw new YardMapUploadError(408, "The upload timed out. Select the image and try again.");
    throw error;
  } finally {
    req.unpipe(input);
    disconnect.abort();
    res.off("close", onClose);
  }
}
