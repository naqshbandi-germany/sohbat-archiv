-- Anlässe erweitert: Eid, Heilige Nacht, Winter- und Sommercamp; Khutba wird Eid, Camp nach Jahreszeit
ALTER TYPE "Anlass" RENAME TO "Anlass_alt";
CREATE TYPE "Anlass" AS ENUM ('KHATM', 'JUMA', 'EID', 'MAULID', 'HEILIGE_NACHT', 'DHIKR', 'WINTERCAMP', 'SOMMERCAMP', 'SONSTIGES');
ALTER TABLE "Sohbat" ALTER COLUMN "anlass" TYPE "Anlass" USING (
  CASE "anlass"::text
    WHEN 'KHUTBA' THEN 'EID'
    WHEN 'CAMP' THEN CASE WHEN extract(month FROM "datum") IN (12, 1, 2) THEN 'WINTERCAMP' ELSE 'SOMMERCAMP' END
    ELSE "anlass"::text
  END
)::"Anlass";
DROP TYPE "Anlass_alt";

ALTER TABLE "Sohbat" ADD COLUMN "anlassZusatz" TEXT;
