'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { anmeldungNoetig } from '@/lib/auth'
import { darfBearbeiten, darfFreigeben } from '@/lib/rollen'
import { mailFreigegeben, mailVorgelegt, mailZurueckgegeben } from '@/lib/mail'
import { pdfErzeugen } from '@/lib/pdf'

export type Ergebnis = { ok: true; stand: string; hinweis?: string } | { ok: false; fehler: string }

async function fassungMitRecht(fassungId: string, recht: 'bearbeiten' | 'freigeben' = 'bearbeiten') {
  const b = await anmeldungNoetig()
  const f = await prisma.fassung.findUnique({ where: { id: fassungId } })
  if (!f) throw new Error('Fassung nicht gefunden')
  const darf = recht === 'freigeben' ? darfFreigeben(b, f.sprache) : darfBearbeiten(b, f.sprache)
  if (!darf) throw new Error(recht === 'freigeben' ? 'Freigeben darf nur die Chefredaktion dieser Sprache.' : 'Keine Berechtigung für diese Sprache')
  return { b, f }
}

function neuLaden(nummer: string, sprache: string) {
  revalidatePath(`/redaktion/${nummer}/${sprache}`)
  revalidatePath('/redaktion')
  revalidatePath(`/${sprache}/${nummer}`)
}

/** Speichert Titel und Text als neue Version. `stand` schützt davor, fremde Änderungen zu überschreiben. */
export async function speichern(fassungId: string, stand: string, titel: string, text: string): Promise<Ergebnis> {
  const { b, f } = await fassungMitRecht(fassungId)
  if (f.status === 'FREIGEGEBEN' && !darfFreigeben(b, f.sprache)) {
    return { ok: false, fehler: 'Diese Fassung ist freigegeben. Korrekturen macht jetzt die Chefredaktion.' }
  }
  if (f.aktualisiertAm.toISOString() !== stand) {
    const letzte = await prisma.fassungVersion.findFirst({ where: { fassungId }, orderBy: { erstelltAm: 'desc' }, include: { autor: true } })
    return { ok: false, fehler: `Inzwischen hat ${letzte?.autor?.name ?? 'jemand'} diese Fassung geändert. Bitte die Seite neu laden; deine Änderungen vorher kopieren.` }
  }
  titel = titel.trim()
  text = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (!titel || !text) return { ok: false, fehler: 'Titel und Text dürfen nicht leer sein.' }
  if (titel === f.titel && text === f.text) return { ok: true, stand }
  const [neu] = await prisma.$transaction([
    prisma.fassung.update({
      where: { id: fassungId },
      data: { titel, text, ...(f.status === 'ENTWURF' && { status: 'IN_PRUEFUNG' }) },
    }),
    prisma.fassungVersion.create({ data: { fassungId, titel, text, autorId: b.id } }),
  ])
  neuLaden(f.sohbatNummer, f.sprache)
  return { ok: true, stand: neu.aktualisiertAm.toISOString() }
}

/** Übersetzer meldet die Fassung fertig; die Chefredaktion sieht sie dann unter „Wartet auf deine Freigabe“. */
export async function vorlegen(fassungId: string, stand: string): Promise<Ergebnis> {
  const { b, f } = await fassungMitRecht(fassungId)
  if (f.aktualisiertAm.toISOString() !== stand) return { ok: false, fehler: 'Die Fassung wurde inzwischen geändert. Bitte neu laden.' }
  if (f.status === 'FREIGEGEBEN') return { ok: false, fehler: 'Die Fassung ist schon freigegeben.' }
  const neu = await prisma.fassung.update({ where: { id: fassungId }, data: { status: 'ZUR_FREIGABE', vorgelegtAm: new Date() } })
  neuLaden(f.sohbatNummer, f.sprache)
  await mailVorgelegt(fassungId, b.id).catch((e) => console.error(e))
  return { ok: true, stand: neu.aktualisiertAm.toISOString() }
}

/** Chefredaktion gibt eine vorgelegte Fassung zur weiteren Bearbeitung zurück. */
export async function zurueckgeben(fassungId: string): Promise<Ergebnis> {
  const { b, f } = await fassungMitRecht(fassungId, 'freigeben')
  const neu = await prisma.fassung.update({ where: { id: fassungId }, data: { status: 'IN_PRUEFUNG', vorgelegtAm: null } })
  neuLaden(f.sohbatNummer, f.sprache)
  await mailZurueckgegeben(fassungId, b.id).catch((e) => console.error(e))
  return { ok: true, stand: neu.aktualisiertAm.toISOString() }
}

export async function freigeben(fassungId: string, stand: string): Promise<Ergebnis> {
  const { b, f } = await fassungMitRecht(fassungId, 'freigeben')
  if (f.aktualisiertAm.toISOString() !== stand) return { ok: false, fehler: 'Die Fassung wurde inzwischen geändert. Bitte neu laden.' }
  const neu = await prisma.fassung.update({
    where: { id: fassungId },
    data: { status: 'FREIGEGEBEN', freigegebenAm: new Date(), freigegebenVonId: b.id },
  })
  const pdf = await pdfVersuchen(fassungId)
  neuLaden(f.sohbatNummer, f.sprache)
  await mailFreigegeben(fassungId, b.id).catch((e) => console.error(e))
  return { ok: true, stand: neu.aktualisiertAm.toISOString(), hinweis: pdf }
}

async function pdfVersuchen(fassungId: string) {
  try {
    const r = await pdfErzeugen(fassungId)
    return `PDF erzeugt (${Math.round(r.groesse / 1024)} KB).`
  } catch (e) {
    console.error('PDF', e)
    return 'Das PDF konnte nicht erzeugt werden. Bitte später mit „PDF neu erzeugen“ erneut versuchen.'
  }
}

/** Erzeugt das PDF einer freigegebenen Fassung neu, z. B. nach einer Korrektur. */
export async function pdfNeu(fassungId: string, stand: string): Promise<Ergebnis> {
  const { f } = await fassungMitRecht(fassungId, 'freigeben')
  if (f.status !== 'FREIGEGEBEN') return { ok: false, fehler: 'PDFs gibt es nur für freigegebene Fassungen.' }
  if (f.aktualisiertAm.toISOString() !== stand) return { ok: false, fehler: 'Die Fassung wurde inzwischen geändert. Bitte neu laden.' }
  try {
    const r = await pdfErzeugen(fassungId)
    neuLaden(f.sohbatNummer, f.sprache)
    return { ok: true, stand, hinweis: `PDF neu erzeugt (${Math.round(r.groesse / 1024)} KB).` }
  } catch (e) {
    console.error('PDF', e)
    return { ok: false, fehler: 'Das PDF konnte nicht erzeugt werden. Bitte später erneut versuchen.' }
  }
}

/** Nimmt eine freigegebene Fassung von der Website, sie bleibt in Prüfung. */
export async function zurueckziehen(fassungId: string): Promise<Ergebnis> {
  const { f } = await fassungMitRecht(fassungId, 'freigeben')
  const neu = await prisma.fassung.update({ where: { id: fassungId }, data: { status: 'IN_PRUEFUNG', freigegebenAm: null, freigegebenVonId: null } })
  neuLaden(f.sohbatNummer, f.sprache)
  return { ok: true, stand: neu.aktualisiertAm.toISOString() }
}

export async function kommentarErledigt(kommentarId: string, erledigt: boolean) {
  const k = await prisma.kommentar.findUnique({ where: { id: kommentarId } })
  if (!k) return
  const { f } = await fassungMitRecht(k.fassungId)
  await prisma.kommentar.update({ where: { id: kommentarId }, data: { erledigt } })
  revalidatePath(`/redaktion/${f.sohbatNummer}/${f.sprache}`)
  revalidatePath('/redaktion')
}

export async function kommentarNeu(fassungId: string, absatz: number, text: string) {
  const { b, f } = await fassungMitRecht(fassungId)
  if (!text.trim()) return
  await prisma.kommentar.create({ data: { fassungId, absatz, text: text.trim(), autorId: b.id } })
  revalidatePath(`/redaktion/${f.sohbatNummer}/${f.sprache}`)
}
