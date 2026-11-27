export const dynamic = "force-dynamic";

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join, basename } from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { getPortalFile } from "@/lib/portal-file-access";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string; fileId: string }> }
) {
  const { token, fileId } = await params;
  const access = await getPortalFile(token, fileId);
  if (!access.file) return NextResponse.json({ error: access.error }, { status: access.status });

  const file = access.file;
  if (basename(file.key) !== file.key) return new Response(null, { status: 404 });
  const filePath = join(process.cwd(), "public", "uploads", file.key);
  let size: number;
  try {
    size = (await stat(filePath)).size;
  } catch {
    return new Response(null, { status: 404 });
  }

  const range = request.headers.get("range");
  const match = range?.match(/^bytes=(\d+)-(\d*)$/);
  if (range && !match) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const start = match ? Number(match[1]) : 0;
  const end = match && match[2] ? Number(match[2]) : size - 1;
  if (start >= size || end >= size || start > end) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }

  const isAudio = /^audio\/(wav|x-wav|mpeg|ogg|flac|aac|mp4|webm)$/i.test(file.mimeType);
  const headers = new Headers({
    "Content-Type": isAudio ? file.mimeType : "application/octet-stream",
    "Content-Length": String(end - start + 1),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": isAudio ? "inline" : "attachment",
  });
  if (match) headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  const stream = Readable.toWeb(createReadStream(filePath, { start, end })) as unknown as ReadableStream;
  return new Response(stream, { status: match ? 206 : 200, headers });
}
