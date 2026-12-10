import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: {
      findUnique: vi.fn(),
    },
    projectFile: {
      update: vi.fn(),
    },
  },
}));

vi.mock("fs", () => ({
  existsSync: vi.fn(),
}));

vi.mock("fs/promises", () => ({
  stat: vi.fn(),
  readFile: vi.fn(),
}));

vi.mock("@/lib/audio-transcode", () => ({
  getOrTranscodeAudio: vi.fn(),
}));

import { prisma } from "@/lib/prisma";
import { existsSync } from "fs";
import { stat, readFile } from "fs/promises";
import { getOrTranscodeAudio } from "@/lib/audio-transcode";
import { GET } from "./route";

function makeRequest(token: string, fileId: string) {
  return GET(new Request(`http://localhost/api/portal/${token}/download/${fileId}`), {
    params: Promise.resolve({ token, fileId }),
  });
}

describe("GET /api/portal/[token]/download/[fileId]", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(stat).mockResolvedValue({ size: 5 } as never);
    vi.mocked(readFile).mockResolvedValue(Buffer.from("audio") as never);
    vi.mocked(prisma.projectFile.update).mockResolvedValue({} as never);
    vi.mocked(getOrTranscodeAudio).mockResolvedValue({
      filePath: "/tmp/Master_44.1k.wav",
      contentType: "audio/wav",
      filename: "Master_44.1k.wav",
    });
  });

  it("returns 404 when project or file is not found", async () => {
    vi.mocked(prisma.project.findUnique).mockResolvedValue(null);
    const res = await makeRequest("bad-token", "file-1");
    expect(res.status).toBe(404);
  });

  it("returns 403 when deliverable is behind unpaid invoice", async () => {
    vi.mocked(prisma.project.findUnique).mockResolvedValue({
      id: "proj-1",
      paywallDeliverables: true,
      rating: 5,
      invoice: { paidAt: null, totalCents: 25000, invoiceNumber: "INV-1" },
      files: [{ id: "file-1", key: "k.wav", name: "Master.wav", mimeType: "audio/wav", type: "DELIVERABLE", isPublic: true }],
    } as never);

    const res = await makeRequest("tok-1", "file-1");
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.paywallLocked).toBe(true);
  });

  it("returns 403 when deliverable is missing rating", async () => {
    vi.mocked(prisma.project.findUnique).mockResolvedValue({
      id: "proj-1",
      paywallDeliverables: false,
      rating: null,
      invoice: null,
      files: [{ id: "file-1", key: "k.wav", name: "Master.wav", mimeType: "audio/wav", type: "DELIVERABLE", isPublic: true }],
    } as never);

    const res = await makeRequest("tok-1", "file-1");
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.ratingLocked).toBe(true);
  });

  it("returns 403 when file is marked private", async () => {
    vi.mocked(prisma.project.findUnique).mockResolvedValue({
      id: "proj-1",
      paywallDeliverables: false,
      rating: 5,
      invoice: null,
      files: [{ id: "file-1", key: "k.wav", name: "Bounce.wav", mimeType: "audio/wav", type: "WORKING", isPublic: false }],
    } as never);

    const res = await makeRequest("tok-1", "file-1");
    expect(res.status).toBe(403);
  });

  it("downloads unlocked deliverable", async () => {
    vi.mocked(prisma.project.findUnique).mockResolvedValue({
      id: "proj-1",
      paywallDeliverables: true,
      rating: 5,
      invoice: { paidAt: new Date(), totalCents: 25000, invoiceNumber: "INV-1" },
      files: [{ id: "file-1", key: "k.wav", name: "Master.wav", mimeType: "audio/wav", type: "DELIVERABLE", isPublic: true }],
    } as never);

    const res = await makeRequest("tok-1", "file-1");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("Master_44.1k.wav");
  });
});
