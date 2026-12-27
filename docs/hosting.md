# Hosting auf Vercel mit Prisma Postgres

Einmalige Einrichtung. Die Klicks im Dashboard macht die Projektleitung; die Befehle laufen in
PowerShell im Projektordner (dort, wo das Repo ausgecheckt ist). Docker Desktop muss laufen.

## 1. Projekt in Vercel anlegen

1. Auf vercel.com im Team, in dem auch die Madrasa liegt: **Add New… → Project**.
2. Bei „Import Git Repository“ `naqshbandi-germany/sohbat-archiv` wählen.
   Erscheint es nicht: **Adjust GitHub App Permissions** → dem Repo Zugriff geben.
3. Framework wird als Next.js erkannt. Sonst nichts ändern, Umgebungsvariablen jetzt noch **nicht** eintragen.
4. **Deploy** klicken. Der erste Build **schlägt fehl** (es gibt noch keine Datenbank). Das ist erwartet.

## 2. Datenbank anlegen und verbinden

1. Im neuen Projekt: **Storage → Create Database → Prisma Postgres**.
2. Region **Frankfurt (eu-central-1)** wählen (die Website läuft ebenfalls in Frankfurt, siehe `vercel.json`).
3. Name z. B. `sohbat-archiv`, Tarif nach Bedarf (Speicher: anfangs etwa 70 MB, pro Jahr kommen
   einige hundert MB dazu, vor allem durch die PDFs).
4. Mit dem Projekt verbinden, Umgebungen **Production und Preview** anhaken.
   Vercel legt dabei `DATABASE_URL` an (**geheim**).
5. **Deployments → letzter Build → Redeploy.** Jetzt legt der Build die Tabellen an
   (`prisma migrate deploy`) und die Seite ist erreichbar, noch ohne Sohbats.

## 3. Weitere Umgebungsvariablen

Unter **Settings → Environment Variables** (nur Production):

| Variable | Wert | Art |
| --- | --- | --- |
| `NICHT_INDEXIEREN` | `1` | öffentlich |

Damit nehmen Suchmaschinen die Seite nicht auf, solange sie noch nicht offiziell ist. Zum Start
die Variable löschen und neu deployen.

## 4. Daten übertragen

Die Verbindung zur Online-Datenbank steht in Vercel unter **Storage → Datenbank → Connect / .env.local**
(Wert von `DATABASE_URL`, beginnt mit `postgres://`). Diesen Wert **nicht** in Dateien, Mails oder Chats kopieren,
nur direkt in PowerShell:

```powershell
$env:ZIEL_DATABASE_URL = Read-Host "DATABASE_URL der Online-Datenbank"
& "C:\Program Files\Git\bin\bash.exe" skripte/daten-uebertragen.sh
```

(Git Bash ausdrücklich angeben: Ein einfaches `bash` startet unter Windows oft das Linux-Subsystem,
das die Variable nicht sieht.)

Das Skript prüft, dass die Online-Datenbank auf demselben Stand und noch leer ist, kopiert alles in
einer Transaktion und vergleicht am Ende die Zahlen. Benutzer werden nicht kopiert.

## 5. Ersten Admin anlegen

Im selben PowerShell-Fenster (die Variable ist noch gesetzt):

```powershell
$env:DATABASE_URL = $env:ZIEL_DATABASE_URL; npm run admin -- "<deine E-Mail>" "<dein Name>" "https://<Adresse der Seite>"
```

Der ausgegebene Link (7 Tage gültig) führt zum Passwortsetzen. Danach das Fenster schließen,
damit die Verbindung nicht in der Sitzung bleibt. Weitere Personen lädst du dann in der Redaktion
unter „Benutzer“ ein.

## 6. Domain (später)

Unter **Settings → Domains** die gewünschte Adresse eintragen, z. B. `sohbat.osmanische-herberge.de`,
und den angezeigten DNS-Eintrag (CNAME) beim Anbieter der Domain anlegen.

## Hinweise

- **Zwischenspeicher:** Übersicht und Leseseiten werden zwischengespeichert, damit Aufrufe kaum CPU-Zeit kosten.
  Änderungen über Redaktion, Admin-Bereich und Upload erscheinen sofort (`archivGeaendert` in `src/lib/speicher.ts`).
  Wer direkt in die Online-Datenbank schreibt (SQL, `npm run import`), sieht die Änderung spätestens nach einem Tag
  oder sofort, nachdem in der Redaktion die Angaben einer beliebigen Sohbat gespeichert wurden.
- **Links:** `@/components/link` statt `next/link` verwenden. Next lädt sonst jeden sichtbaren Link vorab.
- **Merge = Deploy:** Jeder Push auf `main` geht live. Migrationen laufen nur bei Production-Builds,
  Vorschau-Builds von Branches lassen die Datenbank unverändert.
- **PDF-Größe:** Vercel liefert Antworten bis 4,5 MB aus. Das größte PDF hat derzeit 4,48 MB. Größere PDFs
  müssten vor dem Hochladen verkleinert werden, oder die Dateien kommen später in Vercel Blob.
- **Sicherung:** Prisma Postgres sichert die Datenbank selbst. Zusätzlich kann man mit `pg_dump` jederzeit
  eine lokale Kopie ziehen.

## E-Mail-Benachrichtigungen (Resend)

Die Redaktion verschickt Mails bei Zuteilung, Vorlage zur Freigabe, Rückgabe, Freigabe und bei Einladungen.
Ohne die beiden Variablen unten wird nichts verschickt; Einladungslinks werden dann wie bisher zum Kopieren angezeigt.

1. Bei [Resend](https://resend.com) die Absender-Domain bestätigen (DNS-Einträge beim Domain-Anbieter), falls noch nicht geschehen.
2. In Resend unter **API Keys** einen Schlüssel mit „Sending access“ anlegen.
3. In Vercel → **Settings → Environment Variables**, für **Production**:
   - `RESEND_API_KEY` = der Schlüssel (**geheim**, „Sensitive“ anhaken)
   - `EMAIL_FROM` = z. B. `Sohbat-Archiv <redaktion@deine-domain.de>` (**öffentlich**, ohne Anführungszeichen)
   - optional `APP_URL` = Adresse für Links in den Mails, z. B. eine eigene Domain (**öffentlich**). Ohne sie gilt die Produktionsadresse von Vercel.
4. **Redeploy**.

Jede Person kann Benachrichtigungen unter „Mein Profil“ abschalten. Einladungen kommen immer.
Ausprobieren ohne Versand: `npx tsx --conditions=react-server skripte/mail-test.ts`

## Upload-Schnittstelle für den Sohbat-Skill

Damit der Sohbat-Skill neue Sohbats direkt ins Online-Archiv lädt:

1. Einen Schlüssel erzeugen (PowerShell, im Projektordner):
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
2. In Vercel unter **Settings → Environment Variables**: `UPLOAD_SCHLUESSEL` = dieser Wert, **geheim**
   („Sensitive“ anhaken), nur **Production**. Danach **Redeploy**.
3. Denselben Wert in der lokalen `.env` des Projekts als `UPLOAD_SCHLUESSEL=…` eintragen (ohne
   Anführungszeichen); dort liest ihn `skripte/hochladen.py`.

Probe: `python skripte/hochladen.py <JJMMTT>` gibt pro Sohbat aus, was übernommen wurde.
