import { z } from 'zod'
import { NUMMER, SPRACHE, uploadPruefen } from '@/lib/upload-zugang'
import { archivGeaendert } from '@/lib/speicher'
import { fehlendeDateien, nachUebernahme, ordnerUebernehmen } from '@/lib/uebernahme'

export const maxDuration = 60

const Fassung = z.object({
  sprache: z.string().regex(SPRACHE),
  titel: z.string().max(300).nullable(),
  sprecher: z.string().max(200).nullable(),
  anlass: z.string().max(200).nullable(),
  datumText: z.string().max(200).nullable(),
  ort: z.string().max(200).nullable(),
  hinweis: z.string().max(2000).nullable(),
  text: z.string().min(1).max(500_000),
  kommentare: z.array(z.object({ autor: z.string().max(200), zitat: z.string().max(2000), text: z.string().max(5000) })).max(500),
})
const Ordner = z.object({
  nummer: z.string().regex(NUMMER),
  fassungen: z.array(Fassung).max(7),
  youtube: z.string().regex(/^[A-Za-z0-9_-]{11}$/).nullish(),
  dauerMinuten: z.number().int().min(1).max(600).nullish(),
  entwuerfe: z.array(Fassung).max(7).optional(),
  dateien: z.array(z.object({
    name: z.string().min(1).max(250),
    art: z.enum(['PDF', 'DOCX', 'SRT', 'SONSTIGES']),
    sprache: z.string().regex(SPRACHE).nullable(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })).max(100),
})

/**
 * Übernimmt eine Sohbat (Angaben, freigegebene DE/EN-Fassungen, Entwürfe mit Kommentaren).
 * Antwort: was übernommen wurde und welche Dateien (Prüfsummen) noch hochzuladen sind.
 */
export async function POST(req: Request) {
  // erst den Body lesen, sonst bricht die Verbindung ab, bevor der Absender die Fehlermeldung bekommt
  const json = await req.json().catch(() => null)
  const verboten = uploadPruefen(req)
  if (verboten) return verboten
  const d = Ordner.safeParse(json)
  if (!d.success) return Response.json({ fehler: 'Ungültige Daten', details: d.error.issues.slice(0, 5) }, { status: 400 })
  const erg = await ordnerUebernehmen(d.data, 'Hochgeladen vom Sohbat-Skill')
  if (!erg) return Response.json({ fehler: 'Keine Fassung enthalten.' }, { status: 400 })
  try {
    const fehlend = await fehlendeDateien(d.data.nummer, d.data.dateien)
    const { zugeteilt } = await nachUebernahme([d.data.nummer])
    return Response.json({ ...erg, fehlend, zugeteilt })
  } finally {
    archivGeaendert() // erst zum Schluss: nachUebernahme ändert Titel und Angaben noch
  }
}
