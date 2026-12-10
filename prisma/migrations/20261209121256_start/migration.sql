-- Suchkonfiguration (Wortstämme) je Sprache der Fassung
CREATE OR REPLACE FUNCTION suche_konfig(sprache text) RETURNS regconfig
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE sprache
    WHEN 'de' THEN 'german'::regconfig
    WHEN 'en' THEN 'english'::regconfig
    WHEN 'tr' THEN 'turkish'::regconfig
    WHEN 'fr' THEN 'french'::regconfig
    WHEN 'it' THEN 'italian'::regconfig
    ELSE 'simple'::regconfig
  END
$$;

-- CreateEnum
CREATE TYPE "Anlass" AS ENUM ('KHATM', 'JUMA', 'DHIKR', 'CAMP', 'MAULID', 'KHUTBA', 'SONSTIGES');

-- CreateEnum
CREATE TYPE "FassungStatus" AS ENUM ('ENTWURF', 'IN_PRUEFUNG', 'FREIGEGEBEN');

-- CreateEnum
CREATE TYPE "Rolle" AS ENUM ('ADMIN', 'REDAKTEUR');

-- CreateEnum
CREATE TYPE "DateiArt" AS ENUM ('PDF', 'DOCX', 'SRT', 'SONSTIGES');

-- CreateTable
CREATE TABLE "Benutzer" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rolle" "Rolle" NOT NULL DEFAULT 'REDAKTEUR',
    "sprachen" TEXT[],
    "passwortHash" TEXT,
    "aktiv" BOOLEAN NOT NULL DEFAULT true,
    "erstelltAm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Benutzer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sprecher" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Sprecher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ort" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Ort_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sohbat" (
    "nummer" TEXT NOT NULL,
    "datum" DATE NOT NULL,
    "anlass" "Anlass" NOT NULL,
    "sprecherId" TEXT NOT NULL,
    "ortId" TEXT,
    "originalsprachen" TEXT[],
    "youtubeUrl" TEXT,
    "dauerMinuten" INTEGER,
    "angabenGeprueft" BOOLEAN NOT NULL DEFAULT false,
    "erstelltAm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aktualisiertAm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Sohbat_pkey" PRIMARY KEY ("nummer")
);

-- CreateTable
CREATE TABLE "Fassung" (
    "id" TEXT NOT NULL,
    "sohbatNummer" TEXT NOT NULL,
    "sprache" TEXT NOT NULL,
    "titel" TEXT NOT NULL,
    "hinweis" TEXT,
    "text" TEXT NOT NULL,
    "status" "FassungStatus" NOT NULL DEFAULT 'ENTWURF',
    "maschinell" BOOLEAN NOT NULL DEFAULT false,
    "freigegebenAm" TIMESTAMP(3),
    "freigegebenVonId" TEXT,
    "suchtext" tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector(suche_konfig("sprache"), coalesce("titel", '')), 'A') ||
        setweight(to_tsvector(suche_konfig("sprache"), coalesce("text", '')), 'B')
    ) STORED,
    "erstelltAm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aktualisiertAm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Fassung_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FassungVersion" (
    "id" TEXT NOT NULL,
    "fassungId" TEXT NOT NULL,
    "titel" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "autorId" TEXT,
    "notiz" TEXT,
    "erstelltAm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FassungVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Kommentar" (
    "id" TEXT NOT NULL,
    "fassungId" TEXT NOT NULL,
    "zitat" TEXT,
    "text" TEXT NOT NULL,
    "autorId" TEXT,
    "erledigt" BOOLEAN NOT NULL DEFAULT false,
    "erstelltAm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Kommentar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Datei" (
    "id" TEXT NOT NULL,
    "sohbatNummer" TEXT NOT NULL,
    "sprache" TEXT,
    "art" "DateiArt" NOT NULL,
    "dateiname" TEXT NOT NULL,
    "mimeTyp" TEXT NOT NULL,
    "groesse" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "inhalt" BYTEA NOT NULL,
    "erstelltAm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Datei_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Schlagwort" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "de" TEXT NOT NULL,
    "en" TEXT NOT NULL,
    "tr" TEXT NOT NULL,
    "fr" TEXT NOT NULL,
    "it" TEXT NOT NULL,
    "synonyme" TEXT[],

    CONSTRAINT "Schlagwort_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SohbatSchlagwort" (
    "sohbatNummer" TEXT NOT NULL,
    "schlagwortId" TEXT NOT NULL,
    "bestaetigt" BOOLEAN NOT NULL DEFAULT false,
    "treffer" INTEGER,

    CONSTRAINT "SohbatSchlagwort_pkey" PRIMARY KEY ("sohbatNummer","schlagwortId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Benutzer_email_key" ON "Benutzer"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Sprecher_slug_key" ON "Sprecher"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Ort_slug_key" ON "Ort"("slug");

-- CreateIndex
CREATE INDEX "Sohbat_datum_idx" ON "Sohbat"("datum");

-- CreateIndex
CREATE INDEX "Fassung_suchtext_idx" ON "Fassung" USING GIN ("suchtext");

-- CreateIndex
CREATE INDEX "Fassung_status_sprache_idx" ON "Fassung"("status", "sprache");

-- CreateIndex
CREATE UNIQUE INDEX "Fassung_sohbatNummer_sprache_key" ON "Fassung"("sohbatNummer", "sprache");

-- CreateIndex
CREATE INDEX "FassungVersion_fassungId_erstelltAm_idx" ON "FassungVersion"("fassungId", "erstelltAm");

-- CreateIndex
CREATE INDEX "Kommentar_fassungId_erledigt_idx" ON "Kommentar"("fassungId", "erledigt");

-- CreateIndex
CREATE INDEX "Datei_sohbatNummer_art_sprache_idx" ON "Datei"("sohbatNummer", "art", "sprache");

-- CreateIndex
CREATE UNIQUE INDEX "Datei_sohbatNummer_sha256_key" ON "Datei"("sohbatNummer", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "Schlagwort_slug_key" ON "Schlagwort"("slug");

-- AddForeignKey
ALTER TABLE "Sohbat" ADD CONSTRAINT "Sohbat_sprecherId_fkey" FOREIGN KEY ("sprecherId") REFERENCES "Sprecher"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sohbat" ADD CONSTRAINT "Sohbat_ortId_fkey" FOREIGN KEY ("ortId") REFERENCES "Ort"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fassung" ADD CONSTRAINT "Fassung_sohbatNummer_fkey" FOREIGN KEY ("sohbatNummer") REFERENCES "Sohbat"("nummer") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fassung" ADD CONSTRAINT "Fassung_freigegebenVonId_fkey" FOREIGN KEY ("freigegebenVonId") REFERENCES "Benutzer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FassungVersion" ADD CONSTRAINT "FassungVersion_fassungId_fkey" FOREIGN KEY ("fassungId") REFERENCES "Fassung"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FassungVersion" ADD CONSTRAINT "FassungVersion_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "Benutzer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Kommentar" ADD CONSTRAINT "Kommentar_fassungId_fkey" FOREIGN KEY ("fassungId") REFERENCES "Fassung"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Kommentar" ADD CONSTRAINT "Kommentar_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "Benutzer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Datei" ADD CONSTRAINT "Datei_sohbatNummer_fkey" FOREIGN KEY ("sohbatNummer") REFERENCES "Sohbat"("nummer") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SohbatSchlagwort" ADD CONSTRAINT "SohbatSchlagwort_sohbatNummer_fkey" FOREIGN KEY ("sohbatNummer") REFERENCES "Sohbat"("nummer") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SohbatSchlagwort" ADD CONSTRAINT "SohbatSchlagwort_schlagwortId_fkey" FOREIGN KEY ("schlagwortId") REFERENCES "Schlagwort"("id") ON DELETE CASCADE ON UPDATE CASCADE;
