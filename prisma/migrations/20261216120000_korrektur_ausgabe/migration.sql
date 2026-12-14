ALTER TABLE "Fassung" ADD COLUMN "ausgabe" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "korrekturTitel" TEXT,
  ADD COLUMN "korrekturText" TEXT,
  ADD COLUMN "korrekturStatus" "FassungStatus";
UPDATE "Fassung" SET "ausgabe" = 1 WHERE "status" = 'FREIGEGEBEN';
