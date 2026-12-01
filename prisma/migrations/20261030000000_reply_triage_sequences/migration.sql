-- CreateEnum
CREATE TYPE "ReplyIntent" AS ENUM ('INTERESTED', 'NOT_NOW', 'PRICING_REQUEST', 'WRONG_CONTACT', 'UNSUBSCRIBED', 'BOOKED', 'UNCLEAR');

-- CreateTable
CREATE TABLE "ReplyTriage" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "intent" "ReplyIntent" NOT NULL,
    "note" TEXT,
    "triaged" BOOLEAN NOT NULL DEFAULT false,
    "triagedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReplyTriage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUpSequence" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "steps" JSONB NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUpSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadSequenceEnrollment" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "currentStep" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadSequenceEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReplyTriage_activityId_key" ON "ReplyTriage"("activityId");

-- CreateIndex
CREATE UNIQUE INDEX "LeadSequenceEnrollment_leadId_sequenceId_key" ON "LeadSequenceEnrollment"("leadId", "sequenceId");

-- CreateIndex
CREATE INDEX "LeadSequenceEnrollment_leadId_idx" ON "LeadSequenceEnrollment"("leadId");

-- CreateIndex
CREATE INDEX "LeadSequenceEnrollment_sequenceId_idx" ON "LeadSequenceEnrollment"("sequenceId");

-- AddForeignKey
ALTER TABLE "ReplyTriage" ADD CONSTRAINT "ReplyTriage_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReplyTriage" ADD CONSTRAINT "ReplyTriage_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadSequenceEnrollment" ADD CONSTRAINT "LeadSequenceEnrollment_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadSequenceEnrollment" ADD CONSTRAINT "LeadSequenceEnrollment_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "FollowUpSequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
