import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { existsSync } from "fs";
import { join } from "path";

export const MAX_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB studio media cap

export function getPrivateUploadsDir(): string {
  return process.env.UPLOADS_DIR?.trim() || join(process.cwd(), "storage", "uploads");
}

export function getLegacyPublicUploadsDir(): string {
  return join(process.cwd(), "public", "uploads");
}

export function resolveUploadReadPath(fileKey: string): string | null {
  if (!fileKey || fileKey.includes("..") || fileKey.includes("/") || fileKey.includes("\\")) {
    return null;
  }

  const privatePath = join(getPrivateUploadsDir(), fileKey);
  if (existsSync(privatePath)) {
    return privatePath;
  }

  const legacyPath = join(getLegacyPublicUploadsDir(), fileKey);
  if (existsSync(legacyPath)) {
    return legacyPath;
  }

  return null;
}

export type DeliverableAccessInput = {
  fileType: string;
  isPublic?: boolean;
  paywallDeliverables: boolean;
  invoicePaid: boolean;
  invoiceTotalCents: number;
  rating: number | null | undefined;
};

export type DeliverableAccessResult =
  | { allowed: true }
  | { allowed: false; reason: "PRIVATE_FILE" | "PAYWALL_LOCKED" | "RATING_LOCKED"; status: 403 };

export function checkDeliverableAccess({
  fileType,
  isPublic = true,
  paywallDeliverables,
  invoicePaid,
  invoiceTotalCents,
  rating,
}: DeliverableAccessInput): DeliverableAccessResult {
  if (!isPublic) {
    return { allowed: false, reason: "PRIVATE_FILE", status: 403 };
  }

  if (fileType !== "DELIVERABLE") {
    return { allowed: true };
  }

  if (paywallDeliverables && invoiceTotalCents > 0 && !invoicePaid) {
    return { allowed: false, reason: "PAYWALL_LOCKED", status: 403 };
  }

  if (rating === null || rating === undefined || rating < 0 || rating > 5) {
    return { allowed: false, reason: "RATING_LOCKED", status: 403 };
  }

  return { allowed: true };
}

let ephemeralSecret: string | undefined;

function getStaffTokenSecret(): string {
  const configured =
    process.env.PORTAL_FILE_SECRET?.trim() ||
    process.env.IG_DM_WEBHOOK_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim();

  if (configured) {
    return configured;
  }

  if (!ephemeralSecret) {
    ephemeralSecret = randomBytes(32).toString("hex");
  }
  return ephemeralSecret;
}

export function createStaffFileAccessToken(fileKey: string): string {
  return createHmac("sha256", getStaffTokenSecret()).update(`staff-file:${fileKey}`).digest("hex");
}

export function verifyStaffFileAccessToken(fileKey: string, token: string | null | undefined): boolean {
  if (!token || !fileKey) {
    return false;
  }

  const expected = createStaffFileAccessToken(fileKey);
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(token, "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, providedBuf);
}
