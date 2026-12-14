-- CreateTable
CREATE TABLE "Zaehler" (
    "tag" DATE NOT NULL,
    "art" TEXT NOT NULL,
    "sohbat" TEXT NOT NULL DEFAULT '',
    "sprache" TEXT NOT NULL,
    "anzahl" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Zaehler_pkey" PRIMARY KEY ("tag","art","sohbat","sprache")
);

-- CreateIndex
CREATE INDEX "Zaehler_art_tag_idx" ON "Zaehler"("art", "tag");
