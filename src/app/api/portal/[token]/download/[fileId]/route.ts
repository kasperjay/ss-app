export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stat, readFile } from "fs/promises";
import { getOrTranscodeAudio } from "@/lib/audio-transcode";
import { checkDeliverableAccess, resolveUploadReadPath } from "@/lib/portal-gating";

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

  const project = await prisma.project.findUnique({
    where: { portalToken: token },
    include: {
      invoice: true,
      files: {
        where: { id: fileId },
      },
    },
  });

  if (!project || project.files.length === 0) {
    return NextResponse.json({ error: "File or project not found" }, { status: 404 });
  }

  const file = project.files[0];

  const access = checkDeliverableAccess({
    fileType: file.type,
    isPublic: file.isPublic,
    paywallDeliverables: project.paywallDeliverables,
    invoicePaid: Boolean(project.invoice?.paidAt),
    invoiceTotalCents: project.invoice?.totalCents ?? 0,
    rating: project.rating,
  });

  if (!access.allowed) {
    if (access.reason === "PAYWALL_LOCKED") {
      return NextResponse.json(
        {
          error: "Payment required. Final deliverables are locked behind an unpaid invoice.",
          paywallLocked: true,
          invoiceNumber: project.invoice?.invoiceNumber,
        },
        { status: 403 }
      );
    }
    if (access.reason === "RATING_LOCKED") {
      return NextResponse.json(
        {
          error: "Mandatory rating and feedback required before accessing final deliverables.",
          ratingLocked: true,
        },
        { status: 403 }
      );
    }
    return NextResponse.json({ error: "This file is private." }, { status: 403 });
  }

  const sourcePath = resolveUploadReadPath(file.key);
  if (!sourcePath) {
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
