import daten from './glossar-daten.json'
import type { Sprache } from './i18n'

/**
 * Glossar der Fachbegriffe (Quelle: Terminologie-Tabelle, als glossar-daten.json eingespielt).
 *
 * - `begriffe`: Schreibweise je Sprache; fehlt eine Sprache, gilt die englische.
 * - `varianten`: eine gemeinsame Liste abweichender Schreibweisen (alle Sprachen); getippte Varianten
 *   ersetzt der Editor durch den Begriff der Sprache (Autokorrektur).
 * - `kursiv`: bei der ersten Nennung kursiv setzen.
 *
 * Arabisch: keine automatische Erkennung und keine Autokorrektur (viele Begriffe sind dort gewöhnliche
 * Wörter); das Glossar dient dort nur dem Nachschlagen und Einfügen.
 *
 * Alles hier ist rein (ohne React/Tiptap) und damit für Tests direkt aufrufbar.
 */
export type GlossarEintrag = {
  id: string
  kursiv: boolean
  begriffe: Partial<Record<Sprache, string>>
  varianten: string[]
  notiz?: string
}

export const GLOSSAR: GlossarEintrag[] = daten as GlossarEintrag[]

/** Sprachen, in denen Begriffe im Text erkannt und Varianten korrigiert werden */
const OHNE_ERKENNUNG: readonly string[] = ['ar']

/** Begriff eines Eintrags in einer Sprache (Rückfall: Englisch, dann die erste vorhandene Sprache). */
export function begriffIn(e: GlossarEintrag, sprache: string): string {
  return e.begriffe[sprache as Sprache] ?? e.begriffe.en ?? Object.values(e.begriffe).find(Boolean) ?? e.id
}

export type Treffer = { start: number; ende: number; eintrag: GlossarEintrag; text: string }
export type Korrektur = {
  /** Beginn des getippten Worts im untersuchten Text */
  start: number
  /** Ende des ersetzten Teils (ein türkisches Suffix wie „'ı“ bleibt dahinter stehen) */
  ende: number
  getippt: string
  begriff: string
  eintrag: GlossarEintrag
  /** true: genau der Begriff wurde getippt (nur schützen, kein Hinweis) */
  still: boolean
}

export type Glossar = {
  sprache: string
  eintraege: GlossarEintrag[]
  /** Fundstellen der Begriffe dieser Sprache (genaue Schreibweise, ganze Wörter, längster zuerst) */
  finde(text: string): Treffer[]
  /** Prüft das Wort direkt vor dem Textende (Cursor) auf eine Variante oder den Begriff selbst */
  korrekturAmEnde(text: string): Korrektur | null
  eintrag(id: string): GlossarEintrag | undefined
  /** Suche über alle Sprachen und Varianten, für „+ Begriff“ */
  suche(q: string): GlossarEintrag[]
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const APOS = `['’ʼ‘\`´]`
/** Apostrophe gleich behandeln */
const apos = (s: string) => s.replace(/['’ʼ‘`´]/g, "'")
/** wie esc, aber jeder Apostroph passt auf jede Apostroph-Form */
const escApos = (s: string) => esc(s).replace(/['’ʼ‘`´]/g, APOS)
/** für die Suche: klein, ohne Akzente und Apostrophe */
export const sucheGlatt = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/['’ʼ‘`´\-]/g, '').replace(/\s+/g, ' ').toLocaleLowerCase('de').trim()

const VOR = '(?<![\\p{L}\\p{N}])'
const NACH = '(?![\\p{L}\\p{N}])'

export function glossarErstellen(sprache: string, eintraege: GlossarEintrag[]): Glossar {
  const erkennen = !OHNE_ERKENNUNG.includes(sprache)
  const nachId = new Map(eintraege.map((e) => [e.id, e]))

  // Begriffe dieser Sprache → Eintrag (bei gleicher Schreibweise gewinnt der erste)
  const begriffe = new Map<string, GlossarEintrag>()
  for (const e of eintraege) {
    const b = begriffIn(e, sprache)
    if (b && !begriffe.has(b)) begriffe.set(b, e)
  }
  const sortiert = [...begriffe.keys()].sort((a, b) => b.length - a.length)
  const begriffRe = erkennen && sortiert.length ? new RegExp(`${VOR}(${sortiert.map(esc).join('|')})${NACH}`, 'gu') : null

  // Varianten (ohne Groß/klein, Apostroph-Form egal) → Eintrag; dazu die Begriffe selbst
  // (getippt in genauer Schreibweise: nur schützen; mit anderem Apostroph: korrigieren)
  const varianten = new Map<string, GlossarEintrag>()
  const schluessel = (s: string) => apos(s).toLocaleLowerCase(sprache)
  for (const e of eintraege) {
    const b = schluessel(begriffIn(e, sprache))
    for (const v of e.varianten) {
      const k = schluessel(v)
      if (k === b || varianten.has(k)) continue
      varianten.set(k, e)
    }
  }
  const alle = [...new Set([...varianten.keys(), ...[...begriffe.keys()].map(schluessel)])].sort((a, b) => b.length - a.length)
  // optionales Suffix nach Apostroph (türkisch „Kuran'ı“, englisch „Koran's“)
  const korrRe = erkennen && alle.length ? new RegExp(`${VOR}(${alle.map(escApos).join('|')})(${APOS}\\p{L}+)?$`, 'iu') : null

  return {
    sprache,
    eintraege,
    finde(text) {
      if (!begriffRe) return []
      const out: Treffer[] = []
      for (const m of text.matchAll(begriffRe)) {
        out.push({ start: m.index!, ende: m.index! + m[1].length, eintrag: begriffe.get(m[1])!, text: m[1] })
      }
      return out
    },
    korrekturAmEnde(text) {
      if (!korrRe) return null
      const m = korrRe.exec(text)
      if (!m) return null
      const getippt = m[1]
      const k = schluessel(getippt)
      const genau = begriffe.get(getippt)
      if (genau) return { start: m.index, ende: m.index + getippt.length, getippt, begriff: getippt, eintrag: genau, still: true }
      // Begriff selbst: nur die Apostroph-Form korrigieren, nie Groß/klein
      const alsBegriff = [...begriffe.entries()].find(([b]) => schluessel(b) === k)
      if (alsBegriff) {
        const [b, e] = alsBegriff
        if (apos(getippt) !== apos(b)) return null // unterscheidet sich nur in Groß/klein
        return { start: m.index, ende: m.index + getippt.length, getippt, begriff: b, eintrag: e, still: false }
      }
      const e = varianten.get(k)
      if (!e) return null
      return { start: m.index, ende: m.index + getippt.length, getippt, begriff: begriffIn(e, sprache), eintrag: e, still: false }
    },
    eintrag: (id) => nachId.get(id),
    suche(q) {
      const g = sucheGlatt(q)
      const name = (e: GlossarEintrag) => begriffIn(e, sprache)
      if (!g) return [...eintraege].sort((a, b) => name(a).localeCompare(name(b), sprache))
      const rang = (e: GlossarEintrag) => {
        const texte = [name(e), ...Object.values(e.begriffe), ...e.varianten].map((t) => sucheGlatt(t ?? ''))
        if (texte[0].startsWith(g)) return 0
        if (texte.some((t) => t.startsWith(g))) return 1
        if (texte.some((t) => t.includes(g))) return 2
        return 9
      }
      return eintraege
        .map((e) => ({ e, r: rang(e) }))
        .filter((x) => x.r < 9)
        .sort((a, b) => a.r - b.r || name(a.e).localeCompare(name(b.e), sprache))
        .map((x) => x.e)
    },
  }
}

const zwischen = new Map<string, Glossar>()
/** Glossar für eine Sprache (aus glossar-daten.json, zwischengespeichert) */
export function glossarFuer(sprache: string): Glossar {
  let g = zwischen.get(sprache)
  if (!g) zwischen.set(sprache, (g = glossarErstellen(sprache, GLOSSAR)))
  return g
}
