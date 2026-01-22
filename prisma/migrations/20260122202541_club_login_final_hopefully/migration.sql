/*
  Warnings:

  - You are about to drop the column `studentClubId` on the `User` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[clubId]` on the table `User` will be added. If there are existing duplicate values, this will fail.

*/
-- DropForeignKey
ALTER TABLE "User" DROP CONSTRAINT "User_studentClubId_fkey";

-- DropIndex
DROP INDEX "User_studentClubId_key";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "studentClubId",
ADD COLUMN     "clubId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_clubId_key" ON "User"("clubId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE SET NULL ON UPDATE CASCADE;
