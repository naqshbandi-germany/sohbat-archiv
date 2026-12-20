-- Automatisch gesicherter Zwischenstand des Redaktions-Editors
ALTER TABLE "Fassung" ADD COLUMN "zwischenTitel" TEXT,
  ADD COLUMN "zwischenText" TEXT,
  ADD COLUMN "zwischenAm" TIMESTAMP(3),
  ADD COLUMN "zwischenVonId" TEXT;
ALTER TABLE "Fassung" ADD CONSTRAINT "Fassung_zwischenVonId_fkey" FOREIGN KEY ("zwischenVonId") REFERENCES "Benutzer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
