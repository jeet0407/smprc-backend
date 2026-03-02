-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'BUDGET_LOCKED';
ALTER TYPE "AuditAction" ADD VALUE 'BUDGET_DEDUCTED';
ALTER TYPE "AuditAction" ADD VALUE 'BUDGET_UNLOCKED';

-- AlterTable
ALTER TABLE "Club" ADD COLUMN     "lockedAllocated" DECIMAL(65,30) NOT NULL DEFAULT 0.0,
ADD COLUMN     "lockedSponsor" DECIMAL(65,30) NOT NULL DEFAULT 0.0;
