/*
  Warnings:

  - The values [FILLED_FINANCIAL_TABLE] on the enum `AuditAction` will be removed. If these variants are still used in the database, this will fail.

*/
-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('PROPOSAL', 'FINANCIAL');

-- AlterEnum
BEGIN;
CREATE TYPE "AuditAction_new" AS ENUM ('CREATED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SKIPPED_ON_LEAVE', 'DELETED', 'FINANCIAL_CREATED', 'FINANCIAL_SUBMITTED', 'FINANCIAL_APPROVED', 'FINANCIAL_REJECTED', 'FINANCIAL_DEADLINE_EXTENDED', 'FINANCIAL_REMINDER_SENT', 'CLUB_CREATED', 'CLUB_ACTIVATED', 'CLUB_DEACTIVATED', 'CLUB_UPDATED', 'CLUB_AUTO_DEACTIVATED', 'FACULTY_CREATED', 'FACULTY_ACTIVATED', 'FACULTY_DEACTIVATED', 'FACULTY_UPDATED', 'SIGNATURE_UPLOADED', 'SIGNATURE_UPDATED', 'BUDGET_LOCKED', 'BUDGET_DEDUCTED', 'BUDGET_UNLOCKED', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED', 'IP_BLOCKED', 'LOGIN_SUCCESS', 'LOGIN_FAILED', 'ACCESS_DENIED');
ALTER TABLE "AuditLog" ALTER COLUMN "action" TYPE "AuditAction_new" USING ("action"::text::"AuditAction_new");
ALTER TYPE "AuditAction" RENAME TO "AuditAction_old";
ALTER TYPE "AuditAction_new" RENAME TO "AuditAction";
DROP TYPE "public"."AuditAction_old";
COMMIT;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "deadlineAt" TIMESTAMP(3),
ADD COLUMN     "eventDate" TIMESTAMP(3),
ADD COLUMN     "extendedDeadlineAt" TIMESTAMP(3),
ADD COLUMN     "isDeadlineExtended" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "proposalId" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "totalAmount" DECIMAL(65,30),
ADD COLUMN     "type" "DocumentType" NOT NULL DEFAULT 'PROPOSAL';

-- CreateIndex
CREATE INDEX "Document_type_idx" ON "Document"("type");

-- CreateIndex
CREATE INDEX "Document_proposalId_idx" ON "Document"("proposalId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
