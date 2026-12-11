-- Rollen: Super-Admin; bisherige Admins werden Super-Admins
ALTER TYPE "Rolle" ADD VALUE 'SUPERADMIN' BEFORE 'ADMIN';
ALTER TYPE "FassungStatus" ADD VALUE 'ZUR_FREIGABE' BEFORE 'FREIGEGEBEN';

ALTER TABLE "Benutzer" ADD COLUMN "chefSprachen" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "kenntnisse" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "geloescht" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Fassung" ADD COLUMN "zugeteiltAnId" TEXT, ADD COLUMN "vorgelegtAm" TIMESTAMP(3);
ALTER TABLE "Fassung" ADD CONSTRAINT "Fassung_zugeteiltAnId_fkey" FOREIGN KEY ("zugeteiltAnId") REFERENCES "Benutzer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Fassung_zugeteiltAnId_idx" ON "Fassung"("zugeteiltAnId");
