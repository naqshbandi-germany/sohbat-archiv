#!/usr/bin/env bash
# Kopiert alle Daten (Sohbats, Fassungen, Versionen, Kommentare, Dateien, Schlagworte) aus der lokalen Datenbank
# in eine Ziel-Datenbank, deren Tabellen schon per Migration angelegt sind und die noch leer ist
# (z. B. Prisma Postgres nach dem ersten Production-Build auf Vercel). Braucht Docker Desktop.
#
#   export ZIEL_DATABASE_URL='postgres://…'     # geheim, nicht in Dateien oder Chats speichern
#   bash skripte/daten-uebertragen.sh
#
# Benutzer und Sitzungen werden nicht kopiert (lokale Testkonten); den ersten Admin online mit
# `npm run admin` anlegen. Läuft in einer einzigen Transaktion: Geht etwas schief, bleibt die Ziel-Datenbank leer.
set -euo pipefail

: "${ZIEL_DATABASE_URL:?Bitte zuerst ZIEL_DATABASE_URL setzen (Verbindung zur Ziel-Datenbank).}"
export Z="$ZIEL_DATABASE_URL"
export Q="${QUELLE_DATABASE_URL:-postgresql://postgres:postgres@host.docker.internal:5433/sohbat_archiv}"
BILD=postgres:17-alpine

ziel() { docker run --rm -i -e Z "$BILD" sh -c "psql \"\$Z\" -v ON_ERROR_STOP=1 -q $*"; }
quelle() { docker run --rm -i -e Q "$BILD" sh -c "psql \"\$Q\" -v ON_ERROR_STOP=1 -q $*"; }

abfrage="'select (select count(*) from public.\"Sohbat\"), (select count(*) from public.\"Fassung\"), (select count(*) from public.\"Datei\"), (select count(*) from public.\"Schlagwort\"), (select count(*) from public.\"SohbatSchlagwort\")'"
vergleichen() {
  a=$(quelle -At -c "$abfrage"); b=$(ziel -At -c "$abfrage")
  echo "  lokal:  $a   (Sohbats|Fassungen|Dateien|Schlagworte|Zuordnungen)"
  echo "  online: $b"
  if [ "$a" = "$b" ]; then echo "Fertig: alles übertragen."; else echo "Achtung: Die Zahlen weichen ab."; exit 1; fi
}
if [ "${NUR_VERGLEICH:-}" = "1" ]; then vergleichen; exit 0; fi

echo "Prüfe die Ziel-Datenbank …"
migr_q=$(quelle -At -c "'select migration_name from public._prisma_migrations where finished_at is not null order by 1'")
migr_z=$(ziel -At -c "'select migration_name from public._prisma_migrations where finished_at is not null order by 1'") || {
  echo "Die Ziel-Datenbank hat noch keine Tabellen. Erst einmal auf Vercel deployen (Production), dann erneut starten."; exit 1; }
if [ "$migr_q" != "$migr_z" ]; then
  echo "Die Migrationen von Quelle und Ziel stimmen nicht überein. Erst beide auf denselben Stand bringen."; exit 1
fi
vorhanden=$(ziel -At -c "'select (select count(*) from public.\"Sohbat\") + (select count(*) from public.\"Benutzer\")'")
if [ "$vorhanden" != "0" ]; then
  echo "Die Ziel-Datenbank enthält schon Daten ($vorhanden Sohbats/Benutzer). Abbruch, damit nichts doppelt oder überschrieben wird."; exit 1
fi

echo "Kopiere die Daten (das dauert je nach Leitung einige Minuten) …"
docker run --rm -e Q "$BILD" sh -c 'pg_dump "$Q" --data-only --no-owner --no-privileges --exclude-table=_prisma_migrations --exclude-table-data="\"Benutzer\"" --exclude-table-data="\"Sitzung\""' \
  | grep -v '^SET transaction_timeout' \
  | sed "s/set_config('search_path', '', false)/set_config('search_path', 'public', false)/" \
  | ziel --single-transaction

echo "Vergleiche die Anzahl der Einträge …"
vergleichen
