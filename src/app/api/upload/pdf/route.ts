import { prisma } from '@/lib/prisma'
import { NUMMER, SPRACHE, uploadPruefen } from '@/lib/upload-zugang'
import { pdfErzeugen, pdfMerkmal } from '@/lib/pdf'
import { revalidatePath } from 'next/cache'

export const maxDuration = 60

/** Freigegebene Fassungen einer Sohbat, für die noch kein (aktuelles) PDF da ist. */
async function offen(nummer: string) {
  const fassungen = await prisma.fassung.findMany({ where: { sohbatNummer: nummer, status: 'FREIGEGEBEN' } })
  const pdfs = await prisma.datei.findMany({ where: { sohbatNummer: nummer, art: 'PDF' }, select: { id: true, sprache: true } })
  return fassungen.filter((f) => {
    if (f.pdfDateiId) return f.pdfMerkmal !== pdfMerkmal(f.titel, f.text) // im Archiv erzeugt, aber veraltet
    return !pdfs.some((p) => p.sprache === f.sprache) // weder erzeugt noch hochgeladen
  })
}

/**
 * PDFs für freigegebene Fassungen, zu denen der Sohbat-Skill kein PDF mitgeschickt hat.
 * Ohne „sprache“: Liste der offenen Sprachen. Mit „sprache“: erzeugt dieses eine PDF (je Aufruf eines, wegen der Laufzeit).
 */
export async function POST(req: Request) {
  const json = await req.json().catch(() => null)
  const verboten = uploadPruefen(req)
  if (verboten) return verboten
  const nummer = String(json?.nummer ?? ''), sprache = json?.sprache ? String(json.sprache) : null
  if (!NUMMER.test(nummer) || (sprache && !SPRACHE.test(sprache))) return Response.json({ fehler: 'Ungültige Angaben.' }, { status: 400 })
  const liste = await offen(nummer)
  if (!sprache) return Response.json({ offen: liste.map((f) => f.sprache) })
  const f = liste.find((x) => x.sprache === sprache)
  if (!f) return Response.json({ ok: true, erzeugt: false })
  try {
    const r = await pdfErzeugen(f.id)
    revalidatePath(`/${sprache}/${nummer}`)
    return Response.json({ ok: true, erzeugt: true, kb: Math.round(r.groesse / 1024) })
  } catch (e) {
    console.error('PDF beim Upload', nummer, sprache, e)
    return Response.json({ fehler: 'PDF konnte nicht erzeugt werden; in der Redaktion „PDF neu erzeugen“ versuchen.' }, { status: 500 })
  }
}
