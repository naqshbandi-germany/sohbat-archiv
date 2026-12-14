/**
 * Übernimmt die mit export_ordner.py gelesenen Sohbat-Ordner in die Datenbank (DATABASE_URL).
 *
 *   python skripte/export_ordner.py "<OneDrive>\Dokumente\Sohbats" import-daten/ordner.json
 *   npm run import -- import-daten/ordner.json
 *
 * Für das Online-Archiv stattdessen: python skripte/hochladen.py <JJMMTT> (siehe README).
 * Bereits vorhandene Sohbats werden aktualisiert, Dateien über ihre Prüfsumme nur einmal gespeichert.
 */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { prisma } from '../src/lib/prisma'
import { dateiSpeichern, nachUebernahme, ordnerUebernehmen, type UOrdner } from '../src/lib/uebernahme'

type Ordner = Omit<UOrdner, 'dateien'> & { dateien: { pfad: string; art: string; sprache: string | null; sha256: string }[] }

async function main() {
  const datei = process.argv[2]
  if (!datei) throw new Error('Pfad zur JSON-Datei fehlt')
  const ordner: Ordner[] = JSON.parse(readFileSync(datei, 'utf-8'))
  const nummern: string[] = []
  for (const o of ordner) {
    const erg = await ordnerUebernehmen({ ...o, dateien: [] })
    if (!erg) continue
    nummern.push(o.nummer)
    let neu = 0
    for (const d of o.dateien) {
      if (await dateiSpeichern(o.nummer, { ...d, name: basename(d.pfad) }, readFileSync(d.pfad))) neu++
    }
    console.log(`${o.nummer}: ${erg.freigegeben.join(', ')}${erg.entwuerfe.length ? ' + Entwurf ' + erg.entwuerfe.join(', ') : ''} · ${neu} neue Dateien`)
  }
  const r = await nachUebernahme(nummern)
  console.log(`Korrekturen und Schlagwort-Vorschläge aktualisiert, ${r.zugeteilt} Fassungen zugeteilt`)
}

main().finally(() => prisma.$disconnect())
