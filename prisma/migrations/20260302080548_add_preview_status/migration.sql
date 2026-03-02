-- AlterEnum
ALTER TYPE "DocumentStatus" ADD VALUE 'PREVIEW';

-- AlterTable
ALTER TABLE "Document" ALTER COLUMN "pdfUrl" DROP NOT NULL;
