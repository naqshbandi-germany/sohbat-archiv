# Sohbat-Archiv

Online-Archiv der verschriftlichten Sohbats in sieben Sprachen (DE, EN, TR, FR, IT, ES, AR; Arabisch von rechts nach links): lesen, suchen, filtern, PDF herunterladen.
Alle Texte und Dateien (PDF, Word, SRT) liegen gesichert in der Postgres-Datenbank.

Technik: Next.js 16, Prisma 5, Postgres-Volltextsuche mit Wortstämmen je Sprache (`suche_konfig()` in der ersten Migration).

## Lokal starten

1. Docker Desktop starten, dann `docker compose up -d` (Postgres auf Port 5433).
2. `npm install`, dann `npx prisma migrate dev`.
3. Bestand übernehmen:
   ```
   python skripte/export_ordner.py "%USERPROFILE%\OneDrive\Dokumente\Sohbats" import-daten/ordner.json
   npm run import -- import-daten/ordner.json
   ```
4. `npm run dev -- -p 3100`, dann http://localhost:3100

## Umgebungsvariablen

| Name | Art | Zweck |
|---|---|---|
| `DATABASE_URL` | **geheim** | Verbindung zur Postgres-Datenbank |
| `UPLOAD_SCHLUESSEL` | **geheim** | Schlüssel, mit dem der Sohbat-Skill hochlädt (mindestens 32 Zeichen) |
| `NICHT_INDEXIEREN` | öffentlich | `1` = Suchmaschinen sollen die Seite nicht aufnehmen (vor dem Start) |

Einrichtung auf Vercel mit Prisma Postgres (eigenes Prisma-Konto) und Übertragung der Daten: [docs/hosting.md](docs/hosting.md).

## Aufbau

- `prisma/schema.prisma`: Sohbat → Fassungen (je Sprache, mit Status Entwurf / in Prüfung / freigegeben, Versionen, Kommentaren) → Dateien → Schlagworte; Benutzer mit Rolle Admin oder Redakteur (pro Sprache).
- `src/app/[lang]`: öffentliche Seiten (Archiv, Leseseite); `src/app/datei/[id]`: PDF-Download.
- `skripte/export_ordner.py`: liest die Sohbat-Ordner mit `docx_lesen.py` aus dem Sohbat-Skill; `skripte/import.ts`: schreibt in die Datenbank.

## Hinweise

- **Neue Migrationen** immer mit `npx prisma migrate dev --create-only` anlegen und prüfen: Prisma kennt die generierte
  Suchspalte `Fassung.suchtext` nicht und will sie sonst ändern. Diese Zeilen aus der Migration löschen.
- **Titel, Video-Link, Dauer, Originalsprache und Anlass** der vorhandenen Sohbats stehen in `skripte/korrekturen.json`
  (abgeglichen mit dem YouTube-Kanal); der Import wendet sie an. Vom Admin geprüfte Sohbats überschreibt er nicht.

## Redaktion

- Adresse: `/redaktion`. Zugang nur per Einladung, keine Selbstregistrierung.
- Ersten Admin anlegen: `npm run admin -- "<E-Mail>" "<Name>" [Basis-URL]` gibt einen Einladungslink aus
  (7 Tage gültig). Weitere Personen lädt ein Admin unter „Benutzer“ ein; den Link schickt er selbst.
- Rollen: **Admin** (alle Sprachen, Benutzer), **Redaktion** (nur zugeordnete Sprachen bearbeiten und freigeben,
  andere Sprachen nur lesen).
- Status je Sprachfassung: Entwurf (von Claude) → In Prüfung (nach der ersten Korrektur) → Freigegeben (öffentlich).
  Jede Speicherung ist eine eigene Version mit Name und Zeit.
- Der Import übernimmt Entwürfe aus `bearbeitung/*_<sprache>_entwurf.docx` und `uebersetzungen/*_<sprache>.docx`
  samt Word-Kommentaren, solange es die Sprache nicht schon freigegeben gibt und niemand daran gearbeitet hat.
- **Admin-Prüfung** unter „Sohbats prüfen“: Datum, Anlass (mit genauem Anlass), Sprecher, Ort, Originalsprache,
  Video und Dauer korrigieren und als geprüft markieren; Schlagwort-Vorschläge mit Textstelle bestätigen oder ablehnen.
- **Schlagworte**: gepflegte Liste mit Bezeichnung in allen Sprachen und Suchbegriffen (`skripte/schlagworte.json`,
  danach im Admin unter „Schlagworte“). `npm run schlagworte` übernimmt neue Einträge und berechnet die Vorschläge;
  der Import tut das am Ende automatisch. Themen, die in fast jeder Sohbat vorkommen, werden seltener vorgeschlagen.
  Bestätigte und abgelehnte Schlagworte bleiben bei jeder Neuberechnung erhalten. Öffentlich erscheinen nur bestätigte.

## Als Nächstes


## Hochladen ins Online-Archiv

Der Sohbat-Skill lädt eine Sohbat aus ihrem Ordner direkt ins Archiv:

```
python skripte/hochladen.py 261204            # ins Online-Archiv (ARCHIV_URL)
python skripte/hochladen.py 261204 --ziel http://localhost:3100
```

Gelesen wird wie beim Import (`export_ordner.py`). Über `POST /api/upload/sohbat` kommen Angaben,
freigegebene DE/EN-Fassungen und Claudes Entwürfe mit Kommentaren; die Antwort nennt die fehlenden
Dateien, die einzeln per `PUT /api/upload/datei` folgen (höchstens 4,4 MB, Grenze von Vercel). Danach laufen
Korrekturen, Schlagwort-Vorschläge und die Zuteilung samt Mail. Was die Redaktion schon bearbeitet hat und
geprüfte Angaben werden nicht überschrieben; wiederholtes Hochladen ist unschädlich.
Zugang: `Authorization: Bearer <UPLOAD_SCHLUESSEL>`; ohne die Variable ist die Schnittstelle abgeschaltet.

## Word-Weg in der Redaktion

Im Editor jeder Fassung: „Als Word herunterladen“ liefert Titel, Text und alle offenen Kommentare als .docx.
In Word frei korrigieren (auch mit „Änderungen nachverfolgen“), Kommentare beantworten, neu setzen, erledigen oder löschen.
„Word-Datei hochladen“ übernimmt den Text als neue Version (Verlauf wie im Web-Editor), erledigte/gelöschte Kommentare
werden erledigt, neue kommen dazu. Die Datei trägt die Fassung und ihren Stand in sich: eine Datei einer anderen
Fassung wird abgelehnt, bei zwischenzeitlichen Änderungen gibt es eine Warnung. Die hochgeladene Datei wird mitgesichert.

Prüfen, dass alle Fassungen verlustfrei durch Word gehen: `npx tsx --conditions=react-server skripte/word-test.ts`

## Rollen und Sprachteams

- **Super-Admin:** alles, lädt auch Admins ein und löscht sie. (`npm run admin` legt einen Super-Admin an.)
- **Admin:** alle Sprachen, Angaben, Schlagworte; lädt die Redaktion ein und löscht sie.
- **Redaktion:** jede Sprache hat ein Team. Übersetzerinnen und Übersetzer bearbeiten und legen „zur Freigabe vor“,
  die **Chefredaktion** der Sprache teilt zu, gibt frei oder zurück. Im Menü zeigt eine Zahl, was auf die eigene Freigabe wartet.
  Unter **„Mein Team“** lädt die Chefredaktion Übersetzer/innen in ihre Sprachen ein (nur als Übersetzer/in, nur
  eigene Sprachen), erneuert Einladungslinks (nur solange noch kein Passwort gesetzt ist) und nimmt Leute aus dem Team.
  Konten löschen, Rollen und Chefredaktion vergeben bleibt bei den Admins.
- **Sprachkenntnisse** pro Person: Muttersprache, fließend (etwa C1/C2), gut (etwa B2). Ins Team einer Sprache gehört nur,
  wer sie als Muttersprache oder fließend spricht. Dazu mindestens „gut“ in Deutsch oder Englisch (Pflicht); zugeteilt wird nur, wer die Originalsprache der Sohbat versteht.
- **Zuteilung:** automatisch nach dem Import und per Knopf „Offene automatisch zuteilen“: an passende Teammitglieder mit den
  wenigsten offenen Aufgaben, die Chefredaktion nur, wenn sonst niemand passt. Von Hand über „Zugeteilt an“.
- **Löschen:** Wer noch nichts bearbeitet hat, wird ganz gelöscht; sonst bleiben Name und Beiträge im Verlauf, Zugang,
  E-Mail-Adresse, Teams und Kenntnisse werden entfernt.

## Statistik

Unter „Statistik“ (nur Admins) stehen Aufrufe der Leseseiten und PDF-Downloads je Sprache, je Monat und je
Sohbat, dazu die Browsersprache der Leser. Gezählt wird anonym in der Tabelle `Zaehler` (Summen pro Tag, keine
Cookies, keine IP-Adressen) über `navigator.sendBeacon` an `/api/zaehlen`; Neuladen in derselben Sitzung zählt
nicht doppelt (sessionStorage), bekannte Roboter werden ignoriert. Deshalb ist kein Cookie-Hinweis nötig.

## PDFs

Beim Freigeben einer Fassung erzeugt das Archiv das PDF selbst (`src/lib/pdf.ts`), in der Gestaltung der
Word-Vorlage (Bilder und Schriften in `vorlage/`). Korrekturen an einer freigegebenen Fassung macht nur
die Chefredaktion an: Freigegebene Fassungen sind gesperrt, „Korrektur beginnen“ öffnet eine
Arbeitskopie (die Website zeigt weiter die freigegebene Fassung), „Korrektur freigeben“ übernimmt sie als
neue Ausgabe und erzeugt das PDF neu. Die Ausgabe wird nur intern in der Redaktion angezeigt.
Lädt der Sohbat-Skill eine freigegebene Fassung ohne PDF hoch (der Normalfall: der Skill baut keine PDFs
mehr), erzeugt `skripte/hochladen.py` es danach über `/api/upload/pdf`. Öffentlich angeboten wird je Sprache das neueste PDF. Lokal setzt Chrome oder Edge den Text
(`CHROMIUM_PFAD`, öffentlich, falls nicht gefunden), auf Vercel `@sparticuz/chromium`.
