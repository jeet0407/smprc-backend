/*
  Warnings:

  - You are about to drop the column `facultyId` on the `DocumentFlowStep` table. All the data in the column will be lost.
  - Added the required column `assignedRole` to the `DocumentFlowStep` table without a default value. This is not possible if the table is not empty.

*/
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "UserRole" ADD VALUE 'OFFICE_CLERK';
ALTER TYPE "UserRole" ADD VALUE 'CHAIRMAN_F_SW';
ALTER TYPE "UserRole" ADD VALUE 'ASSOCIATE_DEAN_SW';
ALTER TYPE "UserRole" ADD VALUE 'DEAN_SW';

-- DropForeignKey
ALTER TABLE "DocumentFlowStep" DROP CONSTRAINT "DocumentFlowStep_facultyId_fkey";

-- DropIndex
DROP INDEX "DocumentFlowStep_documentId_status_idx";

-- DropIndex
DROP INDEX "DocumentFlowStep_facultyId_status_idx";

-- AlterTable
ALTER TABLE "DocumentFlowStep" DROP COLUMN "facultyId",
ADD COLUMN     "assignedRole" "UserRole" NOT NULL,
ADD COLUMN     "assignedUserId" TEXT;

-- CreateIndex
CREATE INDEX "DocumentFlowStep_assignedRole_status_idx" ON "DocumentFlowStep"("assignedRole", "status");

-- AddForeignKey
ALTER TABLE "DocumentFlowStep" ADD CONSTRAINT "DocumentFlowStep_assignedUserId_fkey" FOREIGN KEY ("assignedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
