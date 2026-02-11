/*
  Warnings:

  - You are about to drop the column `totalSpent` on the `Club` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Club" DROP COLUMN "totalSpent",
ADD COLUMN     "allocatedSpent" DECIMAL(65,30) NOT NULL DEFAULT 0.0;
