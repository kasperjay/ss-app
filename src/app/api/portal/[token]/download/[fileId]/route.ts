export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { join, basename } from "path";
import { existsSync } from "fs";
import { stat, readFile } from "fs/promises";
import { getOrTranscodeAudio } from "@/lib/audio-transcode";
import { getPortalFile } from "@/lib/portal-file-access";

const UPLOADS_DIR = join(process.cwd(), "public", "uploads");

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string; fileId: string }> }
) {
  const { token, fileId } = await params;
  const { searchParams } = new URL(request.url);
  const requestedFormat = (searchParams.get("format") || "wav").toLowerCase() as "wav" | "mp3";
  const requestedRate = searchParams.get("rate") === "48000" ? 48000 : 44100;

  if (!token || !fileId) {
    return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
  }

  const access = await getPortalFile(token, fileId);
  if (!access.file) return NextResponse.json({ error: access.error }, { status: access.status });
  const file = access.file;
  if (basename(file.key) !== file.key) return NextResponse.json({ error: "File not found" }, { status: 404 });

  const sourcePath = join(UPLOADS_DIR, file.key);
  if (!existsSync(sourcePath)) {
    return NextResponse.json({ error: "Underlying file not found on disk" }, { status: 404 });
  }

  // Increment downloadCount asynchronously
  prisma.projectFile.update({
    where: { id: file.id },
    data: { downloadCount: { increment: 1 } },
  }).catch(() => {});

  try {
    let deliverPath = sourcePath;
    let deliverContentType = file.mimeType;
    let deliverFilename = file.name;

    // Transcode audio if it's an audio deliverable or working bounce
    if (file.mimeType.startsWith("audio/")) {
      const transcodeResult = await getOrTranscodeAudio(sourcePath, {
        format: requestedFormat,
        sampleRate: requestedRate,
      });
      deliverPath = transcodeResult.filePath;
      deliverContentType = transcodeResult.contentType;
      deliverFilename = transcodeResult.filename;
    }

    const fileStat = await stat(deliverPath);
    const fileBuffer = await readFile(deliverPath);

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": deliverContentType,
        "Content-Length": String(fileStat.size),
        "Content-Disposition": `attachment; filename="${encodeURIComponent(deliverFilename)}"`,
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (error) {
    console.error("Error delivering audio download:", error);
    return NextResponse.json({ error: "Failed to stream download" }, { status: 500 });
  }
}
