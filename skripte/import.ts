/**
 * Übernimmt die mit export_ordner.py gelesenen Sohbat-Ordner in die Datenbank.
 *
 *   python skripte/export_ordner.py "<OneDrive>\Dokumente\Sohbats" import-daten/ordner.json
 *   npm run import -- import-daten/ordner.json
 *
 * Bereits vorhandene Sohbats werden aktualisiert, Dateien über ihre Prüfsumme nur einmal gespeichert.
 * Fassungen, die ein Redakteur schon bearbeitet hat (mehr als eine Version), bleiben unverändert.
 * Die importierten DE/EN-Fassungen sind vom Herausgeber geprüft und gelten als freigegeben.
 */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { Anlass, DateiArt, PrismaClient } from '@prisma/client'
import { alleVorschlaegeBerechnen } from '../src/lib/schlagwort-vorschlag'
import { automatischZuteilen } from '../src/lib/zuteilung'
import { mailZugeteilt } from '../src/lib/mail'
import { SPRACHEN } from '../src/lib/i18n'

type Fassung = {
  sprache: string; titel: string | null; sprecher: string | null; anlass: string | null
  datumText: string | null; ort: string | null; hinweis: string | null; text: string
  kommentare: { autor: string; zitat: string; text: string }[]
}
type Ordner = { nummer: string; fassungen: Fassung[]; entwuerfe?: Fassung[]; dateien: { pfad: string; art: string; sprache: string | null; sha256: string }[] }

const prisma = new PrismaClient()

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

const MIME: Record<string, string> = {
  PDF: 'application/pdf',
  DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  SRT: 'application/x-subrip',
}

async function main() {
  const datei = process.argv[2]
  if (!datei) throw new Error('Pfad zur JSON-Datei fehlt')
  const ordner: Ordner[] = JSON.parse(readFileSync(datei, 'utf-8'))
  const korrekturen: Record<string, Korrektur> = JSON.parse(readFileSync(new URL('./korrekturen.json', import.meta.url), 'utf-8'))
  for (const o of ordner) {
    // Fassungen mit falschem Text (laut korrekturen.json) gar nicht erst übernehmen
    const falsch = korrekturen[o.nummer]?.ausblenden ?? []
    o.fassungen = o.fassungen.filter((f) => !falsch.includes(f.sprache))
    if (!o.fassungen.length && !o.entwuerfe?.length) continue
    const n = o.nummer
    const datum = new Date(Date.UTC(2000 + +n.slice(0, 2), +n.slice(2, 4) - 1, +n.slice(4, 6)))
    const alleF = o.fassungen.length ? o.fassungen : o.entwuerfe!
    const haupt = alleF.find((f) => f.sprache === 'de') ?? alleF[0]
    const name = sprecherName(haupt.sprecher)
    const sprecher = await prisma.sprecher.upsert({ where: { slug: slug(name) }, create: { slug: slug(name), name }, update: {} })
    const ortN = ortName(haupt.ort ?? alleF.find((f) => f.ort)?.ort ?? null)
    const ort = ortN ? await prisma.ort.upsert({ where: { slug: slug(ortN) }, create: { slug: slug(ortN), name: ortN }, update: {} }) : null
    const angaben = {
      datum, anlass: anlassAus(haupt.anlass, haupt.titel ?? '', datum),
      sprecherId: sprecher.id, ortId: ort?.id ?? null,
    }
    const vorhanden = await prisma.sohbat.findUnique({ where: { nummer: n } })
    if (vorhanden?.angabenGeprueft) {
      // Vom Admin geprüfte Angaben nicht überschreiben
    } else {
      await prisma.sohbat.upsert({
        where: { nummer: n },
        create: { nummer: n, ...angaben, originalsprachen: ['de'] },
        update: angaben,
      })
    }
    for (const f of o.fassungen) {
      const titel = titelText(f.titel, n)
      const alt = await prisma.fassung.findUnique({
        where: { sohbatNummer_sprache: { sohbatNummer: n, sprache: f.sprache } },
        include: { _count: { select: { versionen: true } } },
      })
      if (alt && alt._count.versionen > 1) continue
      const fassung = await prisma.fassung.upsert({
        where: { sohbatNummer_sprache: { sohbatNummer: n, sprache: f.sprache } },
        create: { sohbatNummer: n, sprache: f.sprache, titel, hinweis: f.hinweis, text: f.text, status: 'FREIGEGEBEN', freigegebenAm: new Date() },
        update: { titel, hinweis: f.hinweis, text: f.text },
      })
      await prisma.fassungVersion.deleteMany({ where: { fassungId: fassung.id } })
      await prisma.fassungVersion.create({ data: { fassungId: fassung.id, titel, text: f.text, notiz: 'Import aus dem Sohbat-Ordner' } })
    }
    // Entwürfe von Claude: nur wenn es die Sprache noch nicht freigegeben gibt und noch niemand daran gearbeitet hat
    for (const e of o.entwuerfe ?? []) {
      if (o.fassungen.some((f) => f.sprache === e.sprache)) continue
      const alt = await prisma.fassung.findUnique({
        where: { sohbatNummer_sprache: { sohbatNummer: n, sprache: e.sprache } },
        include: { versionen: { select: { autorId: true } } },
      })
      if (alt && (alt.status === 'FREIGEGEBEN' && !falsch.includes(e.sprache) || alt.versionen.some((v) => v.autorId))) continue
      const titel = titelText(e.titel, n)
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
    }
    let neu = 0
    for (const d of o.dateien) {
      const da = await prisma.datei.findUnique({ where: { sohbatNummer_sha256: { sohbatNummer: n, sha256: d.sha256 } }, select: { id: true } })
      if (da) continue
      const inhalt = readFileSync(d.pfad)
      const art = (['PDF', 'DOCX', 'SRT'].includes(d.art) ? d.art : 'SONSTIGES') as DateiArt
      await prisma.datei.create({
        data: { sohbatNummer: n, sprache: d.sprache, art, dateiname: basename(d.pfad), mimeTyp: MIME[art] ?? 'application/octet-stream', groesse: inhalt.length, sha256: d.sha256, inhalt },
      })
      neu++
    }
    console.log(`${n}: ${o.fassungen.map((f) => f.sprache).join(', ')} · ${neu} neue Dateien`)
  }
  await korrekturenAnwenden(ordner.map((o) => o.nummer))
}

type Korrektur = {
  youtube?: string; min?: number; original?: string[]; anlass?: Anlass; zusatz?: string
  titel?: Record<string, string>; ausblenden?: string[]
}

/** Titel, Video, Dauer, Originalsprache und Anlass aus skripte/korrekturen.json (abgeglichen mit dem YouTube-Kanal). */
async function korrekturenAnwenden(nummern: string[]) {
  const alle: Record<string, Korrektur> = JSON.parse(readFileSync(new URL('./korrekturen.json', import.meta.url), 'utf-8'))
  for (const n of nummern) {
    const k = alle[n]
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
  console.log('Korrekturen angewendet')
  // Schlagwort-Vorschläge (bestätigte und abgelehnte bleiben)
  if (await prisma.schlagwort.count()) {
    const r = await alleVorschlaegeBerechnen()
    console.log(`${r.vorschlaege} Schlagwort-Vorschläge berechnet`)
  }
  // neue Entwürfe dem passenden Teammitglied zuteilen
  const neu = await automatischZuteilen([...SPRACHEN])
  await mailZugeteilt(neu)
  console.log(`${neu.length} Fassungen zugeteilt`)
}

main().finally(() => prisma.$disconnect())
