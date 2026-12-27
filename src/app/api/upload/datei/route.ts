import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { NUMMER, SPRACHE, uploadPruefen } from '@/lib/upload-zugang'
import { dateiSpeichern } from '@/lib/uebernahme'
import { archivGeaendert } from '@/lib/speicher'

export const maxDuration = 60

// Vercel nimmt höchstens 4,5 MB pro Anfrage an
const MAX = 4.4 * 1024 * 1024

/** Eine Datei (PDF, Word, SRT) zu einer schon übernommenen Sohbat: Inhalt roh im Body, Angaben in der Adresse. */
export async function PUT(req: Request) {
  // erst den Body lesen, sonst bricht die Verbindung ab, bevor der Absender die Fehlermeldung bekommt
  const inhalt = Buffer.from(await req.arrayBuffer())
  const verboten = uploadPruefen(req)
  if (verboten) return verboten
  const p = new URL(req.url).searchParams
  const nummer = p.get('nummer') ?? '', name = p.get('name') ?? '', art = p.get('art') ?? '', sprache = p.get('sprache') || null
  if (!NUMMER.test(nummer) || !name || name.length > 250 || !['PDF', 'DOCX', 'SRT', 'SONSTIGES'].includes(art) || (sprache && !SPRACHE.test(sprache))) {
    return Response.json({ fehler: 'Ungültige Angaben zur Datei.' }, { status: 400 })
  }
  if (!(await prisma.sohbat.findUnique({ where: { nummer }, select: { nummer: true } }))) {
    return Response.json({ fehler: `Sohbat ${nummer} gibt es noch nicht.` }, { status: 404 })
  }
  if (!inhalt.length) return Response.json({ fehler: 'Leere Datei.' }, { status: 400 })
  if (inhalt.length > MAX) return Response.json({ fehler: `${name} ist größer als 4,4 MB.` }, { status: 413 })
  const sha256 = createHash('sha256').update(inhalt).digest('hex')
  if (p.get('sha256') && p.get('sha256') !== sha256) return Response.json({ fehler: 'Datei unvollständig übertragen (Prüfsumme).' }, { status: 400 })
  const neu = await dateiSpeichern(nummer, { name, art, sprache, sha256 }, inhalt)
  if (neu && art === 'PDF') archivGeaendert()
  return Response.json({ neu, sha256 })
}
