import { prisma } from "@/lib/prisma";

export async function getPortalFile(token: string, fileId: string) {
  if (!token || !fileId) return { file: null, error: "File or project not found", status: 404 } as const;

  const project = await prisma.project.findUnique({
    where: { portalToken: token },
    include: {
      invoice: true,
      files: { where: { id: fileId, isPublic: true } },
    },
  });
  if (!project || !project.files.length) {
    return { file: null, error: "File or project not found", status: 404 } as const;
  }

  const file = project.files[0];
  if (file.type === "DELIVERABLE") {
    if (project.paywallDeliverables && project.invoice && !project.invoice.paidAt && project.invoice.totalCents > 0) {
      return { file: null, error: "Payment required", status: 403 } as const;
    }
    if (project.rating === null || project.rating < 0 || project.rating > 5) {
      return { file: null, error: "Rating and feedback required", status: 403 } as const;
    }
  }
  return { file, error: null, status: 200 } as const;
}
