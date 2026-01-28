-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'CLUB_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'CLUB_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'CLUB_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'CLUB_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'FACULTY_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'FACULTY_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'FACULTY_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'FACULTY_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LOGIN_SUCCESS';
ALTER TYPE "AuditAction" ADD VALUE 'LOGIN_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'ACCESS_DENIED';
