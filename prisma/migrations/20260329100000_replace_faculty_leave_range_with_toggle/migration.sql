ALTER TABLE "User"
ADD COLUMN IF NOT EXISTS "isOnLeave" BOOLEAN NOT NULL DEFAULT false;

UPDATE "User"
SET "isOnLeave" = true
WHERE "id" IN (
  SELECT DISTINCT "facultyId"
  FROM "FacultyLeave"
  WHERE NOW() BETWEEN "fromDate" AND "toDate"
);

DROP TABLE IF EXISTS "FacultyLeave";
