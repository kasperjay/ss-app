import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    projectFile: {
      findFirst: vi.fn(),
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

import { prisma } from "@/lib/prisma";
import { existsSync } from "fs";
import { stat, readFile } from "fs/promises";
import { createStaffFileAccessToken } from "@/lib/portal-gating";
import { GET } from "./route";

function makeRequest(filename: string, query = "") {
  const url = `http://localhost/api/uploads/${filename}${query}`;
  return GET(new Request(url), { params: Promise.resolve({ filename }) });
}

describe("GET /api/uploads/[filename]", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(stat).mockResolvedValue({ size: 5 } as never);
    vi.mocked(readFile).mockResolvedValue(Buffer.from("audio") as never);
  });

  it("rejects path traversal filenames", async () => {
    const res = await makeRequest("..%2Fsecret.wav");
    expect(res.status).toBe(400);
    expect(prisma.projectFile.findFirst).not.toHaveBeenCalled();
  });

  it("returns 404 when no database record exists", async () => {
    vi.mocked(prisma.projectFile.findFirst).mockResolvedValue(null);
    const res = await makeRequest("unknown-key.wav");
    expect(res.status).toBe(404);
  });

  it("blocks DELIVERABLE when paywall invoice is unpaid", async () => {
    vi.mocked(prisma.projectFile.findFirst).mockResolvedValue({
      id: "file-1",
      key: "master.wav",
      name: "Master.wav",
      mimeType: "audio/wav",
      type: "DELIVERABLE",
      isPublic: true,
      project: {
        paywallDeliverables: true,
        rating: 5,
        invoice: { paidAt: null, totalCents: 35000 },
      },
    } as never);

    const res = await makeRequest("master.wav");
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.paywallLocked).toBe(true);
    expect(readFile).not.toHaveBeenCalled();
  });

  it("blocks DELIVERABLE when mandatory rating is missing", async () => {
    vi.mocked(prisma.projectFile.findFirst).mockResolvedValue({
      id: "file-1",
      key: "master.wav",
      name: "Master.wav",
      mimeType: "audio/wav",
      type: "DELIVERABLE",
      isPublic: true,
      project: {
        paywallDeliverables: true,
        rating: null,
        invoice: { paidAt: new Date(), totalCents: 35000 },
      },
    } as never);

    const res = await makeRequest("master.wav");
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.ratingLocked).toBe(true);
    expect(readFile).not.toHaveBeenCalled();
  });

  it("blocks private files when no staff access token is provided", async () => {
    vi.mocked(prisma.projectFile.findFirst).mockResolvedValue({
      id: "file-1",
      key: "bounce.wav",
      name: "Bounce.wav",
      mimeType: "audio/wav",
      type: "WORKING",
      isPublic: false,
      project: {
        paywallDeliverables: false,
        rating: null,
        invoice: null,
      },
    } as never);

    const res = await makeRequest("bounce.wav");
    expect(res.status).toBe(403);
    expect(readFile).not.toHaveBeenCalled();
  });

  it("allows staff preview with valid access token even when paywalled and private", async () => {
    vi.mocked(prisma.projectFile.findFirst).mockResolvedValue({
      id: "file-1",
      key: "master.wav",
      name: "Master.wav",
      mimeType: "audio/wav",
      type: "DELIVERABLE",
      isPublic: false,
      project: {
        paywallDeliverables: true,
        rating: null,
        invoice: { paidAt: null, totalCents: 35000 },
      },
    } as never);

    const token = createStaffFileAccessToken("master.wav");
    const res = await makeRequest("master.wav", `?access=${token}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("private");
  });

  it("serves unlocked DELIVERABLE with private cache headers", async () => {
    vi.mocked(prisma.projectFile.findFirst).mockResolvedValue({
      id: "file-1",
      key: "master.wav",
      name: "Master.wav",
      mimeType: "audio/wav",
      type: "DELIVERABLE",
      isPublic: true,
      project: {
        paywallDeliverables: true,
        rating: 5,
        invoice: { paidAt: new Date(), totalCents: 35000 },
      },
    } as never);

    const res = await makeRequest("master.wav");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("private");
  });
});
