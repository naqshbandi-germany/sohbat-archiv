-- AlterTable
ALTER TABLE "Benutzer" ADD COLUMN     "einladungBis" TIMESTAMP(3),
ADD COLUMN     "einladungHash" TEXT,
ADD COLUMN     "letzteAnmeldung" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Kommentar" ADD COLUMN     "absatz" INTEGER;

-- CreateTable
CREATE TABLE "Sitzung" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "benutzerId" TEXT NOT NULL,
    "ablauf" TIMESTAMP(3) NOT NULL,
    "erstelltAm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sitzung_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Sitzung_tokenHash_key" ON "Sitzung"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "Benutzer_einladungHash_key" ON "Benutzer"("einladungHash");

-- AddForeignKey
ALTER TABLE "Sitzung" ADD CONSTRAINT "Sitzung_benutzerId_fkey" FOREIGN KEY ("benutzerId") REFERENCES "Benutzer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

