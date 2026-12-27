'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { aktuellerBenutzer, anmeldungNoetig } from '@/lib/auth'
import { darfBearbeiten, darfFreigeben } from '@/lib/rollen'
import { mailFreigegeben, mailVorgelegt, mailZurueckgegeben } from '@/lib/mail'
import { pdfErzeugen } from '@/lib/pdf'
import { archivGeaendert } from '@/lib/speicher'

export type Ergebnis = { ok: true; stand: string; hinweis?: string } | { ok: false; fehler: string }

async function fassungMitRecht(fassungId: string, recht: 'bearbeiten' | 'freigeben' = 'bearbeiten') {
  const b = await anmeldungNoetig()
  const f = await prisma.fassung.findUnique({ where: { id: fassungId } })
  if (!f) throw new Error('Fassung nicht gefunden')
  const darf = recht === 'freigeben' ? darfFreigeben(b, f.sprache) : darfBearbeiten(b, f.sprache)
  if (!darf) throw new Error(recht === 'freigeben' ? 'Freigeben darf nur die Chefredaktion dieser Sprache.' : 'Keine Berechtigung für diese Sprache')
  return { b, f }
}

/** leert den automatisch gesicherten Zwischenstand (nach Speichern, Freigabe, Korrektur) */
const OHNE_ZWISCHENSTAND = { zwischenTitel: null, zwischenText: null, zwischenAm: null, zwischenVonId: null }

function neuLaden(nummer: string, sprache: string) {
  revalidatePath(`/redaktion/${nummer}/${sprache}`)
  revalidatePath('/redaktion')
  revalidatePath(`/${sprache}/${nummer}`)
}

/** Speichert Titel und Text als neue Version. `stand` schützt davor, fremde Änderungen zu überschreiben. */
export async function speichern(fassungId: string, stand: string, titel: string, text: string): Promise<Ergebnis> {
  const { b, f } = await fassungMitRecht(fassungId)
  const korrektur = f.status === 'FREIGEGEBEN'
  if (korrektur && f.korrekturText == null) {
    return { ok: false, fehler: 'Diese Fassung ist freigegeben. Zum Ändern zuerst „Korrektur beginnen“.' }
  }
  if (f.aktualisiertAm.toISOString() !== stand) {
    const letzte = await prisma.fassungVersion.findFirst({ where: { fassungId }, orderBy: { erstelltAm: 'desc' }, include: { autor: true } })
    return { ok: false, fehler: `Inzwischen hat ${letzte?.autor?.name ?? 'jemand'} diese Fassung geändert. Bitte die Seite neu laden; deine Änderungen vorher kopieren.` }
  }
  titel = titel.trim()
  text = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (!titel || !text) return { ok: false, fehler: 'Titel und Text dürfen nicht leer sein.' }
  if (korrektur ? titel === f.korrekturTitel && text === f.korrekturText : titel === f.titel && text === f.text) {
    if (f.zwischenAm) await zwischenstandLeeren(f.id, f.aktualisiertAm)
    return { ok: true, stand }
  }
  const [neu] = await prisma.$transaction([
    prisma.fassung.update({
      where: { id: fassungId },
      // in der Korrektur nur die Arbeitskopie; die Website zeigt weiter die freigegebene Ausgabe
      data: { ...OHNE_ZWISCHENSTAND, ...(korrektur ? { korrekturTitel: titel, korrekturText: text } : { titel, text, ...(f.status === 'ENTWURF' && { status: 'IN_PRUEFUNG' as const }) }) },
    }),
    prisma.fassungVersion.create({ data: { fassungId, titel, text, autorId: b.id } }),
  ])
  neuLaden(f.sohbatNummer, f.sprache)
  return { ok: true, stand: neu.aktualisiertAm.toISOString() }
}

/** Zwischenstand leeren, ohne aktualisiertAm (den „stand“ der offenen Editoren) zu verändern */
async function zwischenstandLeeren(fassungId: string, aktualisiertAm: Date) {
  await prisma.fassung.updateMany({ where: { id: fassungId, aktualisiertAm }, data: { ...OHNE_ZWISCHENSTAND, aktualisiertAm } })
}

export type Zwischenergebnis = { ok: true; am: string | null } | { ok: false; fehler: string }

/**
 * Sichert den Stand des Editors automatisch als Zwischenstand: keine Version im Verlauf, kein Statuswechsel,
 * aktualisiertAm bleibt (sonst schlüge das nächste „Speichern“ wegen des geänderten Stands fehl).
 * Gleiche Rechte und dieselbe Prüfung auf fremde Änderungen wie beim Speichern.
 * Entspricht der Text wieder der gespeicherten Fassung, wird der Zwischenstand geleert (am = null).
 */
export async function zwischenspeichern(fassungId: string, stand: string, titel: string, text: string): Promise<Zwischenergebnis> {
  // nicht wie fassungMitRecht zur Anmeldung umleiten: die Sicherung läuft von selbst, die Seite soll stehen bleiben
  const b = await aktuellerBenutzer()
  if (!b) return { ok: false, fehler: 'Du bist abgemeldet. Bitte deine Änderungen kopieren und dich in einem neuen Tab wieder anmelden.' }
  const f = await prisma.fassung.findUnique({ where: { id: fassungId } })
  if (!f) return { ok: false, fehler: 'Fassung nicht gefunden.' }
  if (!darfBearbeiten(b, f.sprache)) return { ok: false, fehler: 'Keine Berechtigung für diese Sprache.' }
  const korrektur = f.status === 'FREIGEGEBEN'
  if (korrektur && f.korrekturText == null) return { ok: false, fehler: 'Diese Fassung ist freigegeben. Zum Ändern zuerst „Korrektur beginnen“.' }
  if (f.aktualisiertAm.toISOString() !== stand) {
    const letzte = await prisma.fassungVersion.findFirst({ where: { fassungId }, orderBy: { erstelltAm: 'desc' }, include: { autor: true } })
    return { ok: false, fehler: `Inzwischen hat ${letzte?.autor?.name ?? 'jemand'} diese Fassung gespeichert. Bitte deine Änderungen kopieren und die Seite neu laden.` }
  }
  titel = titel.trim()
  text = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  const wieGespeichert = korrektur ? titel === f.korrekturTitel && text === f.korrekturText : titel === f.titel && text === f.text
  const am = wieGespeichert ? null : new Date()
  const r = await prisma.fassung.updateMany({
    where: { id: fassungId, aktualisiertAm: f.aktualisiertAm },
    data: am ? { zwischenTitel: titel, zwischenText: text, zwischenAm: am, zwischenVonId: b.id, aktualisiertAm: f.aktualisiertAm } : { ...OHNE_ZWISCHENSTAND, aktualisiertAm: f.aktualisiertAm },
  })
  if (!r.count) return { ok: false, fehler: 'Inzwischen hat jemand diese Fassung gespeichert. Bitte deine Änderungen kopieren und die Seite neu laden.' }
  return { ok: true, am: am?.toISOString() ?? null }
}

/** Übersetzer meldet die Fassung fertig; die Chefredaktion sieht sie dann unter „Wartet auf deine Freigabe“. */
export async function vorlegen(fassungId: string, stand: string): Promise<Ergebnis> {
  const { b, f } = await fassungMitRecht(fassungId)
  if (f.aktualisiertAm.toISOString() !== stand) return { ok: false, fehler: 'Die Fassung wurde inzwischen geändert. Bitte neu laden.' }
  if (f.status === 'FREIGEGEBEN' && f.korrekturText == null) return { ok: false, fehler: 'Die Fassung ist schon freigegeben.' }
  const neu = await prisma.fassung.update({
    where: { id: fassungId },
    data: f.status === 'FREIGEGEBEN' ? { korrekturStatus: 'ZUR_FREIGABE', vorgelegtAm: new Date() } : { status: 'ZUR_FREIGABE', vorgelegtAm: new Date() },
  })
  neuLaden(f.sohbatNummer, f.sprache)
  await mailVorgelegt(fassungId, b.id).catch((e) => console.error(e))
  return { ok: true, stand: neu.aktualisiertAm.toISOString() }
}

/** Chefredaktion gibt eine vorgelegte Fassung zur weiteren Bearbeitung zurück. */
export async function zurueckgeben(fassungId: string): Promise<Ergebnis> {
  const { b, f } = await fassungMitRecht(fassungId, 'freigeben')
  const neu = await prisma.fassung.update({
    where: { id: fassungId },
    data: f.status === 'FREIGEGEBEN' ? { korrekturStatus: 'IN_PRUEFUNG', vorgelegtAm: null } : { status: 'IN_PRUEFUNG', vorgelegtAm: null },
  })
  neuLaden(f.sohbatNummer, f.sprache)
  await mailZurueckgegeben(fassungId, b.id).catch((e) => console.error(e))
  return { ok: true, stand: neu.aktualisiertAm.toISOString() }
}

export async function freigeben(fassungId: string, stand: string): Promise<Ergebnis> {
  const { b, f } = await fassungMitRecht(fassungId, 'freigeben')
  if (f.aktualisiertAm.toISOString() !== stand) return { ok: false, fehler: 'Die Fassung wurde inzwischen geändert. Bitte neu laden.' }
  const korrektur = f.status === 'FREIGEGEBEN'
  if (korrektur && f.korrekturText == null) return { ok: false, fehler: 'Die Fassung ist schon freigegeben.' }
  const ausgabe = f.ausgabe + 1
  const [neu] = await prisma.$transaction([
    prisma.fassung.update({
      where: { id: fassungId },
      data: {
        status: 'FREIGEGEBEN', freigegebenAm: new Date(), freigegebenVonId: b.id, vorgelegtAm: null, ausgabe, ...OHNE_ZWISCHENSTAND,
        ...(korrektur && { titel: f.korrekturTitel!, text: f.korrekturText!, korrekturTitel: null, korrekturText: null, korrekturStatus: null }),
      },
    }),
    prisma.fassungVersion.create({
      data: { fassungId, titel: korrektur ? f.korrekturTitel! : f.titel, text: korrektur ? f.korrekturText! : f.text, autorId: b.id, notiz: `Ausgabe ${ausgabe} freigegeben` },
    }),
  ])
  const pdf = await pdfVersuchen(fassungId)
  archivGeaendert()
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
    archivGeaendert()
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
  if (f.korrekturText != null) return { ok: false, fehler: 'Bitte zuerst die laufende Korrektur freigeben oder verwerfen.' }
  const neu = await prisma.fassung.update({ where: { id: fassungId }, data: { status: 'IN_PRUEFUNG', freigegebenAm: null, freigegebenVonId: null } })
  archivGeaendert()
  neuLaden(f.sohbatNummer, f.sprache)
  return { ok: true, stand: neu.aktualisiertAm.toISOString() }
}

/** Öffnet eine Arbeitskopie der freigegebenen Fassung; die Website zeigt bis zur Freigabe weiter die alte Ausgabe. */
export async function korrekturBeginnen(fassungId: string): Promise<Ergebnis> {
  const { f } = await fassungMitRecht(fassungId, 'freigeben')
  if (f.status !== 'FREIGEGEBEN') return { ok: false, fehler: 'Nur freigegebene Fassungen werden korrigiert.' }
  if (f.korrekturText != null) return { ok: true, stand: f.aktualisiertAm.toISOString() }
  const neu = await prisma.fassung.update({
    where: { id: fassungId },
    data: { korrekturTitel: f.titel, korrekturText: f.text, korrekturStatus: 'IN_PRUEFUNG', ...OHNE_ZWISCHENSTAND },
  })
  neuLaden(f.sohbatNummer, f.sprache)
  return { ok: true, stand: neu.aktualisiertAm.toISOString() }
}

/** Verwirft die Arbeitskopie; es gilt wieder die freigegebene Ausgabe (die Zwischenstände bleiben im Verlauf). */
export async function korrekturVerwerfen(fassungId: string): Promise<Ergebnis> {
  const { f } = await fassungMitRecht(fassungId, 'freigeben')
  const neu = await prisma.fassung.update({
    where: { id: fassungId },
    data: { korrekturTitel: null, korrekturText: null, korrekturStatus: null, vorgelegtAm: null, ...OHNE_ZWISCHENSTAND },
  })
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
