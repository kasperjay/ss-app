export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { stat, readFile } from "fs/promises";
import { prisma } from "@/lib/prisma";
import {
  checkDeliverableAccess,
  resolveUploadReadPath,
  verifyStaffFileAccessToken,
} from "@/lib/portal-gating";

const MIME_MAP: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".m4a": "audio/mp4",
  ".wma": "audio/x-ms-wma",
  ".zip": "application/zip",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ filename: string }> }
) {
  const { filename } = await params;

  if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
    return NextResponse.json({ error: "Invalid filename" }, { status: 400 });
  }

  const fileRecord = await prisma.projectFile.findFirst({
    where: { key: filename },
    include: {
      project: {
        include: {
          invoice: true,
        },
      },
    },
  });

  if (!fileRecord) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const { searchParams } = new URL(request.url);
  const accessToken = searchParams.get("access");
  const isStaffAuthorized = verifyStaffFileAccessToken(filename, accessToken);

  if (!isStaffAuthorized) {
    const access = checkDeliverableAccess({
      fileType: fileRecord.type,
      isPublic: fileRecord.isPublic,
      paywallDeliverables: fileRecord.project.paywallDeliverables,
      invoicePaid: Boolean(fileRecord.project.invoice?.paidAt),
      invoiceTotalCents: fileRecord.project.invoice?.totalCents ?? 0,
      rating: fileRecord.project.rating,
    });

    if (!access.allowed) {
      const message =
        access.reason === "PAYWALL_LOCKED"
          ? "Payment required. Final deliverables are locked behind an unpaid invoice."
          : access.reason === "RATING_LOCKED"
            ? "Mandatory rating and feedback required before accessing final deliverables."
            : "This file is private.";
      return NextResponse.json(
        {
          error: message,
          reason: access.reason,
          paywallLocked: access.reason === "PAYWALL_LOCKED",
          ratingLocked: access.reason === "RATING_LOCKED",
        },
        { status: access.status }
      );
    }
  }

  const filePath = resolveUploadReadPath(filename);
  if (!filePath) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  try {
    const fileStat = await stat(filePath);
    const dotIndex = filename.lastIndexOf(".");
    const ext = dotIndex >= 0 ? filename.slice(dotIndex).toLowerCase() : "";
    const contentType = fileRecord.mimeType || MIME_MAP[ext] || "application/octet-stream";

    const fileBuffer = await readFile(filePath);

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(fileStat.size),
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
        "Accept-Ranges": "bytes",
        "Content-Disposition": `inline; filename="${encodeURIComponent(fileRecord.name || filename)}"`,
      },
    });
  } catch (error) {
    console.error("Error serving file:", error);
    return NextResponse.json({ error: "Failed to read file" }, { status: 500 });
  }
}
