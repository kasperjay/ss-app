import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: { project: { findUnique: vi.fn() } } }));
import { prisma } from "@/lib/prisma";
import { getPortalFile } from "./portal-file-access";

const file = { id: "file-1", type: "DELIVERABLE", isPublic: true };

beforeEach(() => vi.resetAllMocks());

it("does not serve a file without a matching portal token", async () => {
  expect((await getPortalFile("", "file-1")).status).toBe(404);
  expect(prisma.project.findUnique).not.toHaveBeenCalled();
  expect((await getPortalFile("wrong", "file-1")).status).toBe(404);
  expect(prisma.project.findUnique).toHaveBeenCalledWith({
    where: { portalToken: "wrong" },
    include: { invoice: true, files: { where: { id: "file-1", isPublic: true } } },
  });
});

it("does not serve private files or unpaid deliverables", async () => {
  vi.mocked(prisma.project.findUnique).mockResolvedValueOnce({ files: [] } as never);
  expect((await getPortalFile("valid", "private-file")).status).toBe(404);
  vi.mocked(prisma.project.findUnique).mockResolvedValueOnce({ files: [file], paywallDeliverables: true, invoice: { paidAt: null, totalCents: 100 }, rating: 5 } as never);
  expect((await getPortalFile("valid", "file-1")).status).toBe(403);
});

it("requires a rating for deliverables and allows public working files", async () => {
  vi.mocked(prisma.project.findUnique).mockResolvedValueOnce({ files: [file], paywallDeliverables: false, invoice: null, rating: null } as never);
  expect((await getPortalFile("valid", "file-1")).status).toBe(403);
  vi.mocked(prisma.project.findUnique).mockResolvedValueOnce({ files: [{ ...file, type: "WORKING" }], paywallDeliverables: true, invoice: null, rating: null } as never);
  expect((await getPortalFile("valid", "file-1")).status).toBe(200);
});
