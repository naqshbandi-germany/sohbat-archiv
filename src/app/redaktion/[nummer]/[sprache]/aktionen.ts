'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { anmeldungNoetig, darfSprache } from '@/lib/auth'

export type Ergebnis = { ok: true; stand: string } | { ok: false; fehler: string }

async function fassungMitRecht(fassungId: string) {
  const b = await anmeldungNoetig()
  const f = await prisma.fassung.findUnique({ where: { id: fassungId } })
  if (!f) throw new Error('Fassung nicht gefunden')
  if (!darfSprache(b, f.sprache)) throw new Error('Keine Berechtigung für diese Sprache')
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

export async function freigeben(fassungId: string, stand: string): Promise<Ergebnis> {
  const { b, f } = await fassungMitRecht(fassungId)
  if (f.aktualisiertAm.toISOString() !== stand) return { ok: false, fehler: 'Die Fassung wurde inzwischen geändert. Bitte neu laden.' }
  const neu = await prisma.fassung.update({
    where: { id: fassungId },
    data: { status: 'FREIGEGEBEN', freigegebenAm: new Date(), freigegebenVonId: b.id },
  })
  neuLaden(f.sohbatNummer, f.sprache)
  return { ok: true, stand: neu.aktualisiertAm.toISOString() }
}

/** Nimmt eine freigegebene Fassung von der Website, sie bleibt in Prüfung. */
export async function zurueckziehen(fassungId: string): Promise<Ergebnis> {
  const { f } = await fassungMitRecht(fassungId)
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
