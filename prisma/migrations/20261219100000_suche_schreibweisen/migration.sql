-- Suche: verschiedene Schreibweisen desselben Fachbegriffs gelten als ein Wort.
--
-- suche_normal ersetzt Schreibvarianten religiöser Fachbegriffe durch eine einheitliche Form,
-- bevor der Text in den Suchindex kommt (und in der Suche vor ts_headline / to_tsvector auf titel).
-- Die Liste ist für weitere Begriffe gedacht: einfach eine weitere regexp_replace-Stufe anhängen.
-- WICHTIG: Dieselbe Liste steht in src/lib/archiv.ts (SCHREIBWEISEN) für die Suchanfrage –
-- beide immer zusammen ändern.
-- Nach einer späteren Änderung dieser Funktion den gespeicherten Index neu berechnen lassen:
--   UPDATE "Fassung" SET "text" = "text";
--
-- Quran: Qur'an / Qur’an / Qurʾān / Quran / Qoran / Koran / Coran / Corán / Corano / Kur'an / Kurʾān,
-- jeweils auch als Wortanfang (Qur'anic, Koranvers, coranique, Kur'an'ı). „Kuran“ ohne Apostroph
-- nur als ganzes Wort (sonst träfe es z. B. „Kuranstalt“); türkische Endungen stehen nach Apostroph.
-- Apostrophe werden bewusst NICHT allgemein entfernt (l'homme, Kur'an'ı usw. bleiben).
-- Mawlana: Maulana / Mawlana / Mevlana; Mawlid: Maulid / Mawlid / Mevlid – jeweils auch als Wortanfang.
CREATE OR REPLACE FUNCTION suche_normal(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT regexp_replace(regexp_replace(regexp_replace(
    t,
    $re$\m(?:[qkQK][uU][rR]['’‘ʿʾ`´][aâāáAÂĀÁ][nN]|[qQ][uoUO][rR][aâāáAÂĀÁ][nN]|[kK][oO][rR][aâāáAÂĀÁ][nN]|[cC][oO][rR][aáAÁ][nN][oO]\M|[cC][oO][rR][aáAÁ][nN]|[kK][uU][rR][aâāáAÂĀÁ][nN]\M)$re$,
    'Quran',
    'g'
  ),
    $re$\m(?:mau|maw|mev)lana$re$, 'Mawlana', 'gi'),
    $re$\m(?:mau|maw|mev)lid$re$, 'Mawlid', 'gi')
$$;

-- Generierte Spalten lassen sich nicht ändern: Spalte (mit Index) löschen und neu anlegen.
DROP INDEX IF EXISTS "Fassung_suchtext_idx";
ALTER TABLE "Fassung" DROP COLUMN "suchtext";
ALTER TABLE "Fassung" ADD COLUMN "suchtext" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector(suche_konfig("sprache"), suche_normal(coalesce("titel", ''))), 'A') ||
    setweight(to_tsvector(suche_konfig("sprache"), suche_normal(coalesce("text", ''))), 'B')
) STORED;
CREATE INDEX "Fassung_suchtext_idx" ON "Fassung" USING GIN ("suchtext");
