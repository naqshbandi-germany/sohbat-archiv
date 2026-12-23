import 'server-only'
import { Anlass, DateiArt } from '@prisma/client'
import { prisma } from './prisma'
import { alleVorschlaegeBerechnen } from './schlagwort-vorschlag'
import { automatischZuteilen } from './zuteilung'
import { mailZugeteilt } from './mail'
import { SPRACHEN } from './i18n'
import korrekturenJson from '../../skripte/korrekturen.json'

/*
 * Übernahme eines Sohbat-Ordners ins Archiv: gemeinsam für den Import (npm run import)
 * und die Upload-Schnittstelle (/api/upload/…), über die der Sohbat-Skill hochlädt.
 *
 * - DE/EN-Fassungen sind vom Herausgeber freigegeben und werden als freigegeben übernommen.
 * - Entwürfe von Claude (weitere Sprachen) kommen als Entwurf mit Claudes Kommentaren in die Redaktion.
 * - Was die Redaktion schon bearbeitet hat, und vom Admin geprüfte Angaben bleiben unverändert.
 */

export type UFassung = {
  sprache: string; titel: string | null; sprecher: string | null; anlass: string | null
  datumText: string | null; ort: string | null; hinweis: string | null; text: string
  kommentare: { autor: string; zitat: string; text: string }[]
}
export type UDatei = { name: string; art: string; sprache: string | null; sha256: string }
export type UOrdner = { nummer: string; fassungen: UFassung[]; entwuerfe?: UFassung[]; dateien: UDatei[]; youtube?: string | null; dauerMinuten?: number | null }

export type Ergebnis = { nummer: string; freigegeben: string[]; entwuerfe: string[]; uebersprungen: string[] }

type Korrektur = {
  youtube?: string; min?: number; original?: string[]; anlass?: Anlass; zusatz?: string
  titel?: Record<string, string>; ausblenden?: string[]
}
const KORREKTUREN = korrekturenJson as Record<string, Korrektur>

export const MIME: Record<string, string> = {
  PDF: 'application/pdf',
  DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  SRT: 'application/x-subrip',
}

export const dateiArt = (a: string) => (['PDF', 'DOCX', 'SRT'].includes(a) ? a : 'SONSTIGES') as DateiArt

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function sprecherName(roh: string | null): string {
  if (!roh) return 'Sheikh Hassan'
  const n = roh.replace(/^Scheikh\b/i, 'Sheikh').trim()
  if (/^abdul\s*malik$/i.test(n)) return 'Sheikh Abdul Malik'
  return n
}

function ortName(roh: string | null): string | null {
  if (!roh) return null
  if (/herberge|ottoman/i.test(roh)) return 'Osmanische Herberge, Kall'
  if (/kassel/i.test(roh)) return 'Sufi-Zentrum Kassel'
  return roh.trim()
}

function anlassAus(roh: string | null, titel: string, datum: Date): Anlass {
  const s = `${roh ?? ''} ${titel}`
  const r = roh ?? ''
  if (/\beid\b|\bbayram/i.test(s)) return 'EID'
  if (/maulid|mawlid|mevlid/i.test(s)) return 'MAULID'
  if (/laylat|lailat|kandil|mi'?raj|qadr|bara'?at|raghaib|heilige nacht/i.test(s)) return 'HEILIGE_NACHT'
  if (/camp/i.test(r)) return /winter/i.test(r) || [11, 0, 1].includes(datum.getUTCMonth()) ? 'WINTERCAMP' : 'SOMMERCAMP'
  if (/dhikr|zikir/i.test(r)) return 'DHIKR'
  if (/khatm|khatam|hatim/i.test(r)) return 'KHATM'
  if (/jum/i.test(r)) return 'JUMA'
  // Ohne Angabe: fester Wochenrhythmus (Do Khatm, Fr Juma), der Admin prüft es nach
  const tag = datum.getUTCDay()
  return tag === 4 ? 'KHATM' : tag === 5 ? 'JUMA' : 'SONSTIGES'
}

// Ältere Titel stehen in Großbuchstaben: nur den ersten Buchstaben groß lassen, der Admin korrigiert Nomen
function titelText(roh: string | null, nummer: string): string {
  const t = roh?.replace(/﻿/g, '').trim()
  if (!t) return `Sohbat ${nummer}`
  const buchstaben = t.replace(/[^\p{L}]/gu, '')
  if (buchstaben && buchstaben === buchstaben.toUpperCase() && buchstaben.length > 3) {
    const k = t.toLocaleLowerCase('de')
    return k.charAt(0).toLocaleUpperCase('de') + k.slice(1)
  }
  return t
}

/** Übernimmt Angaben, Fassungen und Entwürfe eines Ordners (ohne Dateien). */
export async function ordnerUebernehmen(o: UOrdner, notiz = 'Import aus dem Sohbat-Ordner'): Promise<Ergebnis | null> {
  // Fassungen mit falschem Text (laut korrekturen.json) gar nicht erst übernehmen
  const falsch = KORREKTUREN[o.nummer]?.ausblenden ?? []
  const fassungen = o.fassungen.filter((f) => !falsch.includes(f.sprache))
  const entwuerfe = o.entwuerfe ?? []
  if (!fassungen.length && !entwuerfe.length) return null
  const n = o.nummer
  const erg: Ergebnis = { nummer: n, freigegeben: [], entwuerfe: [], uebersprungen: [] }
  const datum = new Date(Date.UTC(2000 + +n.slice(0, 2), +n.slice(2, 4) - 1, +n.slice(4, 6)))
  const alleF = fassungen.length ? fassungen : entwuerfe
  // Originalsprache: Eine Fassung mit „Deutsche Übersetzung“ / „English translation“ im Kopf ist nicht das Original
  const uebersetzt = (f: UFassung) => /übersetzung|translation|traduction|traduzione|çeviri|traducción|ترجمة/i.test(f.hinweis ?? '')
  const originale = fassungen.some(uebersetzt) ? fassungen.filter((f) => !uebersetzt(f)).map((f) => f.sprache) : []
  const haupt = alleF.find((f) => f.sprache === (originale[0] ?? 'de')) ?? alleF[0]
  const name = sprecherName(haupt.sprecher)
  const sprecher = await prisma.sprecher.upsert({ where: { slug: slug(name) }, create: { slug: slug(name), name }, update: {} })
  const ortN = ortName(haupt.ort ?? alleF.find((f) => f.ort)?.ort ?? null)
  const ort = ortN ? await prisma.ort.upsert({ where: { slug: slug(ortN) }, create: { slug: slug(ortN), name: ortN }, update: {} }) : null
  const anlass = anlassAus(haupt.anlass, haupt.titel ?? '', datum)
  // Name des Festes oder der Nacht („Laylatul Raghaib“) als Zusatz zum Anlass
  const zusatz = (anlass === 'HEILIGE_NACHT' || anlass === 'EID') && haupt.anlass && !/^(heilige nacht|holy night|eid)$/i.test(haupt.anlass.trim()) ? haupt.anlass.trim() : null
  const angaben = {
    datum, anlass, sprecherId: sprecher.id, ortId: ort?.id ?? null,
    ...(zusatz && { anlassZusatz: zusatz }),
    ...(originale.length && { originalsprachen: originale }),
    ...(o.youtube && { youtubeUrl: `https://www.youtube.com/watch?v=${o.youtube}` }),
    ...(o.youtube && o.dauerMinuten && { dauerMinuten: o.dauerMinuten }),
  }
  const vorhanden = await prisma.sohbat.findUnique({ where: { nummer: n } })
  // vom Admin geprüfte Angaben nicht überschreiben
  if (!vorhanden?.angabenGeprueft) {
    await prisma.sohbat.upsert({
      where: { nummer: n },
      create: { originalsprachen: ['de'], nummer: n, ...angaben },
      update: angaben,
    })
  }
  for (const f of fassungen) {
    const titel = titelText(f.titel, n)
    const alt = await prisma.fassung.findUnique({
      where: { sohbatNummer_sprache: { sohbatNummer: n, sprache: f.sprache } },
      include: { versionen: { select: { autorId: true } } },
    })
    // schon von der Redaktion bearbeitet: nicht überschreiben
    if (alt && alt.versionen.some((v) => v.autorId)) { erg.uebersprungen.push(f.sprache); continue }
    if (alt && alt.text === f.text && alt.titel === titel && alt.status === 'FREIGEGEBEN') { erg.freigegeben.push(f.sprache); continue }
    const fassung = await prisma.fassung.upsert({
      where: { sohbatNummer_sprache: { sohbatNummer: n, sprache: f.sprache } },
      create: { sohbatNummer: n, sprache: f.sprache, titel, hinweis: f.hinweis, text: f.text, status: 'FREIGEGEBEN', freigegebenAm: new Date(), ausgabe: 1 },
      update: {
        titel, hinweis: f.hinweis, text: f.text, status: 'FREIGEGEBEN', maschinell: false, freigegebenAm: alt?.freigegebenAm ?? new Date(),
        ausgabe: alt?.status === 'FREIGEGEBEN' ? alt.ausgabe + 1 : Math.max(1, (alt?.ausgabe ?? 0) + 1),
        korrekturTitel: null, korrekturText: null, korrekturStatus: null,
      },
    })
    await prisma.fassungVersion.deleteMany({ where: { fassungId: fassung.id } })
    await prisma.fassungVersion.create({ data: { fassungId: fassung.id, titel, text: f.text, notiz } })
    erg.freigegeben.push(f.sprache)
  }
  // Entwürfe von Claude: nur wenn es die Sprache noch nicht freigegeben gibt und noch niemand daran gearbeitet hat
  for (const e of entwuerfe) {
    if (fassungen.some((f) => f.sprache === e.sprache)) continue
    const alt = await prisma.fassung.findUnique({
      where: { sohbatNummer_sprache: { sohbatNummer: n, sprache: e.sprache } },
      include: { versionen: { select: { autorId: true } } },
    })
    if (alt) await kommentareNachtragen(alt.id, e.kommentare)
    // freigegeben, von der Redaktion gespeichert oder gerade in Arbeit (Zwischenstand): nicht überschreiben
    if (alt && ((alt.status === 'FREIGEGEBEN' && !falsch.includes(e.sprache)) || alt.versionen.some((v) => v.autorId) || alt.zwischenText != null)) {
      erg.uebersprungen.push(e.sprache)
      continue
    }
    const titel = titelText(e.titel, n)
    // unverändert: nichts neu anlegen, damit erledigte Kommentare erledigt bleiben
    if (alt && alt.status !== 'FREIGEGEBEN' && alt.text === e.text && alt.titel === titel) {
      const da = await prisma.kommentar.findMany({ where: { fassungId: alt.id, autorId: null }, select: { text: true } })
      if (e.kommentare.every((k) => da.some((d) => d.text === k.text))) { erg.entwuerfe.push(e.sprache); continue }
    }
    const daten = { titel, hinweis: e.hinweis, text: e.text, status: 'ENTWURF' as const, maschinell: true, freigegebenAm: null, freigegebenVonId: null }
    const fassung = await prisma.fassung.upsert({
      where: { sohbatNummer_sprache: { sohbatNummer: n, sprache: e.sprache } },
      create: { sohbatNummer: n, sprache: e.sprache, ...daten },
      update: daten,
    })
    await prisma.fassungVersion.deleteMany({ where: { fassungId: fassung.id } })
    await prisma.fassungVersion.create({ data: { fassungId: fassung.id, titel, text: e.text, notiz: 'Entwurf von Claude' } })
    await prisma.kommentar.deleteMany({ where: { fassungId: fassung.id, autorId: null } })
    for (const k of e.kommentare) {
      await prisma.kommentar.create({ data: { fassungId: fassung.id, zitat: k.zitat || null, text: k.text } })
    }
    erg.entwuerfe.push(e.sprache)
  }
  return erg
}

/** Trägt bei Claudes Kommentaren ohne Textstelle die Stelle nach (früher ging sie bei Punkt-Kommentaren verloren). */
async function kommentareNachtragen(fassungId: string, kommentare: UFassung['kommentare']) {
  for (const k of kommentare) {
    if (k.zitat) await prisma.kommentar.updateMany({ where: { fassungId, autorId: null, zitat: null, absatz: null, text: k.text }, data: { zitat: k.zitat } })
  }
}

/** Speichert eine Datei, falls es sie (gleiche Prüfsumme) für die Sohbat noch nicht gibt. */
export async function dateiSpeichern(nummer: string, d: Omit<UDatei, 'sha256'> & { sha256: string }, inhalt: Buffer): Promise<boolean> {
  const da = await prisma.datei.findUnique({ where: { sohbatNummer_sha256: { sohbatNummer: nummer, sha256: d.sha256 } }, select: { id: true } })
  if (da) return false
  const art = dateiArt(d.art)
  await prisma.datei.create({
    data: { sohbatNummer: nummer, sprache: d.sprache, art, dateiname: d.name, mimeTyp: MIME[art] ?? 'application/octet-stream', groesse: inhalt.length, sha256: d.sha256, inhalt },
  })
  return true
}

/** Welche Dateien (Prüfsummen) der Sohbat noch fehlen. */
export async function fehlendeDateien(nummer: string, dateien: UDatei[]): Promise<string[]> {
  const da = await prisma.datei.findMany({ where: { sohbatNummer: nummer, sha256: { in: dateien.map((d) => d.sha256) } }, select: { sha256: true } })
  const vorhanden = new Set(da.map((d) => d.sha256))
  return dateien.filter((d) => !vorhanden.has(d.sha256)).map((d) => d.sha256)
}

/** Nach der Übernahme: Korrekturen, Schlagwort-Vorschläge, Zuteilung neuer Entwürfe samt Mail. */
export async function nachUebernahme(nummern: string[]): Promise<{ zugeteilt: number }> {
  for (const n of nummern) {
    const k = KORREKTUREN[n]
    if (!k) continue
    const s = await prisma.sohbat.findUnique({ where: { nummer: n } })
    if (!s || s.angabenGeprueft) continue
    await prisma.sohbat.update({
      where: { nummer: n },
      data: {
        ...(k.youtube && { youtubeUrl: `https://www.youtube.com/watch?v=${k.youtube}` }),
        ...(k.min && { dauerMinuten: k.min }),
        ...(k.original && { originalsprachen: k.original }),
        ...(k.anlass && { anlass: k.anlass }),
        ...(k.zusatz && { anlassZusatz: k.zusatz }),
      },
    })
    for (const [sprache, titel] of Object.entries(k.titel ?? {})) {
      // nicht, wenn die Redaktion den Titel schon bearbeitet hat
      await prisma.fassung.updateMany({ where: { sohbatNummer: n, sprache, versionen: { none: { autorId: { not: null } } } }, data: { titel } })
    }
    for (const sprache of k.ausblenden ?? []) {
      // nur alte, falsche Importe; Entwürfe und Redaktionsarbeit bleiben
      await prisma.fassung.updateMany({ where: { sohbatNummer: n, sprache, maschinell: false, status: 'FREIGEGEBEN', freigegebenVonId: null }, data: { status: 'ENTWURF', freigegebenAm: null } })
    }
  }
  // Schlagwort-Vorschläge (bestätigte und abgelehnte bleiben)
  if (await prisma.schlagwort.count()) await alleVorschlaegeBerechnen()
  // neue Entwürfe dem passenden Teammitglied zuteilen
  const neu = await automatischZuteilen([...SPRACHEN])
  await mailZugeteilt(neu)
  return { zugeteilt: neu.length }
}
