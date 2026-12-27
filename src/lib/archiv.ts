import type { Anlass } from '@prisma/client'
import { unstable_cache } from 'next/cache'
import { prisma } from './prisma'
import type { Sprache } from './i18n'
import { ARCHIV, HALTBAR } from './speicher'

export type Eintrag = {
  nummer: string
  datum: Date
  anlass: Anlass
  anlassZusatz: string | null
  sprecher: { slug: string; name: string }
  ort: { slug: string; name: string } | null
  originalsprachen: string[]
  dauerMinuten: number | null
  titel: Record<string, string> // nur freigegebene Fassungen
  schlagworte: { slug: string; name: Record<string, string> }[]
}

// Der Zwischenspeicher legt JSON ab, deshalb das Datum als Text
const eintraegeLaden = unstable_cache(async () => {
  const rows = await prisma.sohbat.findMany({
    orderBy: { datum: 'desc' },
    select: {
      nummer: true, datum: true, anlass: true, anlassZusatz: true, originalsprachen: true, dauerMinuten: true,
      sprecher: { select: { slug: true, name: true } },
      ort: { select: { slug: true, name: true } },
      fassungen: { where: { status: 'FREIGEGEBEN' }, select: { sprache: true, titel: true } },
      schlagworte: { where: { bestaetigt: true }, select: { schlagwort: true } },
    },
  })
  return rows
    .filter((r) => r.fassungen.length > 0)
    .map((r) => ({
      nummer: r.nummer, datum: r.datum.toISOString(), anlass: r.anlass, anlassZusatz: r.anlassZusatz, sprecher: r.sprecher, ort: r.ort,
      originalsprachen: r.originalsprachen, dauerMinuten: r.dauerMinuten,
      titel: Object.fromEntries(r.fassungen.map((f) => [f.sprache, f.titel])),
      schlagworte: r.schlagworte.map(({ schlagwort: s }) => ({
        slug: s.slug, name: { de: s.de, en: s.en, tr: s.tr, fr: s.fr, it: s.it, es: s.es, ar: s.ar },
      })),
    }))
}, ['archiv-eintraege'], { tags: [ARCHIV], revalidate: HALTBAR })

/** Alle Sohbats mit mindestens einer freigegebenen Fassung, zwischengespeichert bis zur nächsten Änderung (archivGeaendert). */
export async function alleEintraege(): Promise<Eintrag[]> {
  return (await eintraegeLaden()).map((e) => ({ ...e, datum: new Date(e.datum) }))
}

/** Sprache, in der ein Eintrag angezeigt wird: Lesesprache, sonst Original, sonst erste vorhandene. */
export function anzeigeSprache(e: Pick<Eintrag, 'titel' | 'originalsprachen'>, l: Sprache): string {
  if (e.titel[l]) return l
  const o = e.originalsprachen.find((x) => e.titel[x])
  return o ?? Object.keys(e.titel)[0]
}

// Schreibvarianten religiöser Fachbegriffe, die in der Suche als dasselbe Wort gelten.
// WICHTIG: Dieselbe Liste steht in der Datenbankfunktion suche_normal
// (prisma/migrations/20261219100000_suche_schreibweisen) – beide immer zusammen ändern.
// Quran: Qur'an/Qur’an/Qurʾān/Quran/Qoran/Koran/Coran/Corán/Corano/Kur'an, auch als Wortanfang
// (Qur'anic, Koranvers, coranique, Kur'an'ı); „Kuran“ ohne Apostroph nur als ganzes Wort.
// Mawlana: Maulana/Mawlana/Mevlana; Mawlid: Maulid/Mawlid/Mevlid, jeweils auch als Wortanfang.
const V = '(?<![\\p{L}\\p{N}_])', N = '(?![\\p{L}\\p{N}_])', A = '[aâāá]'
const SCHREIBWEISEN: [RegExp, string][] = [
  [new RegExp(`${V}(?:[qk]ur['’‘ʿʾ\u0060´]${A}n|q[uo]r${A}n|kor${A}n|cor[aá]no${N}|cor[aá]n|kur${A}n${N})`, 'giu'), 'Quran'],
  [new RegExp(`${V}(?:mau|maw|mev)lana`, 'giu'), 'Mawlana'],
  [new RegExp(`${V}(?:mau|maw|mev)lid`, 'giu'), 'Mawlid'],
]

/** Vereinheitlicht Schreibvarianten (wie suche_normal in der Datenbank). */
export function sucheNormal(text: string): string {
  return SCHREIBWEISEN.reduce((t, [muster, ersatz]) => t.replace(muster, ersatz), text.normalize('NFC'))
}

// Suchbegriffe für to_tsquery: nur Buchstaben/Ziffern, jedes Wort auch als Wortanfang.
// Schreibweisen werden vor dem Zerlegen vereinheitlicht, damit „Qur'an“ ein Wort bleibt.
export function suchAnfrage(q: string): string | null {
  const woerter = sucheNormal(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1).slice(0, 8)
  return woerter.length ? woerter.map((w) => `${w}:*`).join(' & ') : null
}

export type Treffer = { nummer: string; sprache: string; rang: number; ausschnitt: string | null }

const START = '⟦', ENDE = '⟧'

/** Volltextsuche in allen freigegebenen Fassungen, je Fassung mit den Wortstämmen ihrer Sprache. */
export async function volltextSuche(q: string, nurTitel: boolean): Promise<Treffer[]> {
  const anfrage = suchAnfrage(q)
  if (!anfrage) return []
  const optionen = `StartSel=${START}, StopSel=${ENDE}, MaxWords=38, MinWords=18, MaxFragments=1`
  if (nurTitel) {
    return prisma.$queryRaw<Treffer[]>`
      SELECT f."sohbatNummer" AS nummer, f.sprache,
             ts_rank(to_tsvector(public.suche_konfig(f.sprache), public.suche_normal(f.titel)), to_tsquery(public.suche_konfig(f.sprache), ${anfrage}))::float AS rang,
             NULL::text AS ausschnitt
      FROM public."Fassung" f
      WHERE f.status = 'FREIGEGEBEN'
        AND to_tsvector(public.suche_konfig(f.sprache), public.suche_normal(f.titel)) @@ to_tsquery(public.suche_konfig(f.sprache), ${anfrage})`
  }
  return prisma.$queryRaw<Treffer[]>`
    SELECT f."sohbatNummer" AS nummer, f.sprache,
           ts_rank(f.suchtext, q)::float AS rang,
           ts_headline(public.suche_konfig(f.sprache), public.suche_normal(regexp_replace(f.text, '[#>*_]', '', 'g')), q, ${optionen}) AS ausschnitt
    FROM public."Fassung" f, LATERAL to_tsquery(public.suche_konfig(f.sprache), ${anfrage}) q
    WHERE f.status = 'FREIGEGEBEN' AND f.suchtext @@ q`
}

export const MARKE = { START, ENDE }

export type Filter = {
  sprecher: string[]; anlass: string[]; ort: string[]; original: string[]; verfuegbar: string[]; jahr: string[]; tag: string[]
}
export const FILTER_SCHLUESSEL = ['sprecher', 'anlass', 'ort', 'original', 'verfuegbar', 'jahr', 'tag'] as const

export function werte(e: Eintrag, k: keyof Filter): string[] {
  switch (k) {
    case 'sprecher': return [e.sprecher.slug]
    case 'anlass': return [e.anlass]
    case 'ort': return e.ort ? [e.ort.slug] : []
    case 'original': return e.originalsprachen
    case 'verfuegbar': return Object.keys(e.titel)
    case 'jahr': return [String(e.datum.getUTCFullYear())]
    case 'tag': return e.schlagworte.map((s) => s.slug)
  }
}

export function passt(e: Eintrag, f: Filter, ausser?: keyof Filter) {
  return FILTER_SCHLUESSEL.every((k) => k === ausser || !f[k].length || werte(e, k).some((v) => f[k].includes(v)))
}
