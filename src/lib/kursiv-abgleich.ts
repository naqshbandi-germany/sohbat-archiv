import { absatzZuDoc, istZitat, praefixVon } from './absatz-doc'
import { GLOSSAR, begriffIn, type GlossarEintrag } from './glossar'

/**
 * „Kursiv aus Original übertragen“: findet zu jeder kursiven Stelle des Originals die passende Stelle der
 * Übersetzung. Der Editor führt damit von Stelle zu Stelle; gesetzt wird nur, was bestätigt wurde.
 *
 * 1. Absätze einander zuordnen (Länge und gemeinsame Wörter), weil Übersetzungen oft anders umbrechen.
 * 2. In den zugeordneten Absätzen suchen: gleiches Wort, Glossarbegriff samt Varianten, ähnliche Umschrift.
 *    Übersetztes (Zitate, Regieanweisungen, ganze Absätze) wird über seine Form zugeordnet und gilt als „vermutet“.
 *
 * Rein (ohne React/Tiptap), Positionen beziehen sich auf den Absatztext ohne Präfix und Auszeichnung.
 */
export type Bereich = { start: number; ende: number }
/** zitat: der ganze Absatz ist ein Zitatblock (wird auf der Website kursiv gezeigt) */
export type KursivStelle = Bereich & { absatz: number; text: string; zitat?: true }
export type Vorschlag = {
  /** Absatz der Übersetzung, in dem die Stelle steht bzw. zu suchen ist */
  absatz: number
  bereich: Bereich | null
  /** sicher: gleiches Wort oder Glossarbegriff; vermutet: ähnlich geschrieben oder nur über die Form zugeordnet */
  art: 'sicher' | 'vermutet' | 'offen'
  /** Stelle ist in der Übersetzung schon kursiv */
  schon: boolean
}

type Zerlegt = { praefix: string; text: string; kursiv: Bereich[] }

/** Absatz ohne Auszeichnung, mit den Bereichen, die kursiv sind */
export function zerlegen(absatz: string): Zerlegt {
  let text = ''
  const kursiv: Bereich[] = []
  for (const k of absatzZuDoc(absatz, null).content[0].content ?? []) {
    const t = k.type === 'text' ? k.text : k.attrs.text
    if (k.marks?.some((m) => m.type === 'italic')) kursiv.push({ start: text.length, ende: text.length + t.length })
    text += t
  }
  return { praefix: praefixVon(absatz), text, kursiv }
}

/** Kursive Stellen und Zitatblöcke des Originals der Reihe nach (ohne Überschriften) */
export function kursivStellen(absaetze: string[]): KursivStelle[] {
  return absaetze.flatMap((a, absatz) => {
    const z = zerlegen(a)
    if (istZitat(z.praefix)) return [{ absatz, start: 0, ende: z.text.length, text: z.text, zitat: true as const }]
    if (z.praefix) return []
    return z.kursiv.filter((b) => /[\p{L}\p{N}]/u.test(z.text.slice(b.start, b.ende))).map((b) => ({ absatz, ...b, text: z.text.slice(b.start, b.ende) }))
  })
}

// ---------- Wörter ----------

type Wort = Bereich & { norm: string }
/** klein, ohne Akzente, Apostrophe, Bindestriche und Leerzeichen */
const norm = (s: string) => s.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase().replace(/ı/g, 'i').replace(/ß/g, 'ss')
const woerter = (s: string): Wort[] => [...s.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m) => ({ start: m.index, ende: m.index + m[0].length, norm: norm(m[0]) }))

function aehnlich(a: string, b: string): number {
  const max = Math.max(a.length, b.length)
  if (!max || Math.abs(a.length - b.length) > max * 0.35) return 0
  let zeile = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const neu = [i]
    for (let j = 1; j <= b.length; j++) neu[j] = Math.min(zeile[j] + 1, neu[j - 1] + 1, zeile[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    zeile = neu
  }
  return 1 - zeile[b.length] / max
}

// ---------- Absätze zuordnen ----------

/** Zu jedem Absatz des Originals der Bereich [von, bis] der Übersetzung */
export function absaetzeZuordnen(quelle: string[], ziel: string[]): { von: number; bis: number }[] {
  const n = quelle.length, m = ziel.length
  if (!m) return quelle.map(() => ({ von: 0, bis: 0 }))
  const wq = quelle.map((t) => new Set(woerter(t).map((w) => w.norm).filter((w) => w.length > 3 || /\d/.test(w))))
  const wz = ziel.map((t) => new Set(woerter(t).map((w) => w.norm).filter((w) => w.length > 3 || /\d/.test(w))))
  const sum = (a: string[]) => a.reduce<number[]>((s, t) => [...s, s[s.length - 1] + t.length + 1], [0])
  const lq = sum(quelle), lz = sum(ziel)
  const faktor = lz[m] / Math.max(1, lq[n])
  const kosten = (i0: number, i1: number, j0: number, j1: number) => {
    if (i0 === i1 || j0 === j1) return 1.6 + Math.min(2, (i0 === i1 ? (lz[j1] - lz[j0]) / faktor : lq[i1] - lq[i0]) / 200)
    const a = (lq[i1] - lq[i0]) * faktor, b = lz[j1] - lz[j0]
    const a0 = new Set<string>(), b0 = new Set<string>()
    for (let i = i0; i < i1; i++) wq[i].forEach((w) => a0.add(w))
    for (let j = j0; j < j1; j++) wz[j].forEach((w) => b0.add(w))
    let gemeinsam = 0
    a0.forEach((w) => { if (b0.has(w)) gemeinsam++ })
    const laenge = Math.abs(Math.log((a + 12) / (b + 12)))
    return 1.4 * laenge - 1.2 * Math.min(1, gemeinsam / Math.max(2, Math.min(a0.size, b0.size) * 0.3)) + 0.35 * (i1 - i0 + j1 - j0 - 2) + 0.45 * (i1 - i0 + j1 - j0)
  }
  const best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(Infinity))
  const her: [number, number][][] = Array.from({ length: n + 1 }, () => [])
  best[0][0] = 0
  const zuege = [[1, 1], [1, 2], [2, 1], [1, 3], [3, 1], [2, 2], [1, 4], [4, 1], [1, 0], [0, 1]]
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    if (best[i][j] === Infinity) continue
    for (const [di, dj] of zuege) {
      if (i + di > n || j + dj > m) continue
      const k = best[i][j] + kosten(i, i + di, j, j + dj)
      if (k < best[i + di][j + dj]) { best[i + di][j + dj] = k; her[i + di][j + dj] = [i, j] }
    }
  }
  const out = new Array<{ von: number; bis: number }>(n)
  for (let i = n, j = m; i > 0 || j > 0;) {
    const [i0, j0] = her[i][j]
    for (let q = i0; q < i; q++) out[q] = j > j0 ? { von: j0, bis: j - 1 } : { von: Math.min(j, m - 1), bis: Math.min(j, m - 1) }
    i = i0; j = j0
  }
  return out
}

// ---------- Stellen suchen ----------

const FORMEN: { innen: RegExp; alle: RegExp }[] = [
  { innen: /^\(.*\)$/s, alle: /\([^()]+\)/g },
  { innen: /^[„“”"«‚‘].*[“”"»‘’][.,!?]?$/s, alle: /[„“”"«][^„“”"«»]+[“”"»]/g },
]

const ZITATFORM = [/^\(.*\)\S?$/s, /^[„“”"«]/]

const varianten = new Map<string, GlossarEintrag[]>()
for (const e of GLOSSAR) for (const w of [...Object.values(e.begriffe), ...e.varianten]) {
  const k = norm(w ?? '')
  if (k) varianten.set(k, [...(varianten.get(k) ?? []), e])
}

type Fund = Bereich & { absatz: number; guete: number }

/** Sucht `muster` (normalisiert) als Folge ganzer Wörter; ähnliche Schreibweisen ab `schwelle` */
function suchen(ws: Wort[], muster: string, anzahl: number, schwelle: number): (Bereich & { guete: number })[] {
  const roh: (Bereich & { guete: number })[] = []
  for (let i = 0; i < ws.length; i++) {
    let s = ''
    for (let j = i; j < Math.min(ws.length, i + anzahl + 2); j++) {
      s += ws[j].norm
      if (s.length > muster.length * 1.4 + 1) break
      const g = s === muster ? 1 : schwelle < 1 && muster.length > 4 && muster.length <= 60 && s.length > muster.length * 0.6 ? aehnlich(s, muster) : 0
      if (g >= schwelle) roh.push({ start: ws[i].start, ende: ws[j].ende, guete: g })
    }
  }
  // überlappende Treffer: der bessere gewinnt
  const out: typeof roh = []
  for (const r of roh.sort((a, b) => b.guete - a.guete || a.start - b.start)) if (!out.some((o) => r.start < o.ende && o.start < r.ende)) out.push(r)
  return out.sort((a, b) => a.start - b.start)
}

/** Schlägt zu jeder kursiven Stelle des Originals (Reihenfolge von kursivStellen) die Stelle der Übersetzung vor. */
export function kursivVorschlaege(quelle: string[], ziel: string[], sprache: string): { stelle: KursivStelle; vorschlag: Vorschlag }[] {
  const q = quelle.map(zerlegen), z = ziel.map(zerlegen)
  const zuord = absaetzeZuordnen(q.map((x) => x.text), z.map((x) => x.text))
  const qw = q.map((x) => woerter(x.text)), zw = z.map((x) => woerter(x.text))
  const vergeben: Fund[] = []
  const frei = (f: Fund) => !vergeben.some((v) => v.absatz === f.absatz && f.start < v.ende && v.start < f.ende)
  const istKursiv = (f: Fund) => istZitat(z[f.absatz].praefix) || z[f.absatz].kursiv.some((b) => b.start <= f.start && b.ende >= f.ende)

  let letzte: { quelle: number; absatz: number } | null = null

  return kursivStellen(quelle).map((stelle) => {
    const { von, bis } = zuord[stelle.absatz] ?? { von: 0, bis: 0 }
    // nicht gefunden: dort suchen lassen, wo die vorige Stelle desselben Originalabsatzes stand
    const leer: Vorschlag = { absatz: letzte?.quelle === stelle.absatz ? letzte.absatz : von, bereich: null, art: 'offen', schon: false }
    if (!z.length) return { stelle, vorschlag: leer }
    const muster = norm(stelle.text), anzahl = woerter(stelle.text).length
    // Lage im Original (0…1 innerhalb der zugeordneten Absätze) und wievieltes Vorkommen des Worts es dort ist
    let q0 = stelle.absatz, q1 = stelle.absatz
    while (q0 > 0 && zuord[q0 - 1].von === von && zuord[q0 - 1].bis === bis) q0--
    while (q1 < q.length - 1 && zuord[q1 + 1].von === von && zuord[q1 + 1].bis === bis) q1++
    const vor = (t: Zerlegt[], a: number, i: number) => t.slice(a, i).reduce((s, x) => s + x.text.length + 1, 0)
    const lage = (vor(q, q0, stelle.absatz) + stelle.start) / Math.max(1, vor(q, q0, q1 + 1))
    const vorkommen = qw.slice(q0, q1 + 1).flatMap((ws, k) => suchen(ws, muster, anzahl, 1).map((f) => ({ ...f, absatz: q0 + k })))
    const nr = vorkommen.findIndex((f) => f.absatz === stelle.absatz && f.start < stelle.ende && stelle.start < f.ende)

    // Zitatblock: entspricht sich eins zu eins, sonst ein ähnlich langer Absatz derselben Form in der Nähe
    if (stelle.zitat) {
      let a = von === bis && q0 === q1 && frei({ absatz: von, start: 0, ende: z[von].text.length, guete: 0 }) ? von : -1
      const form = ZITATFORM.find((f) => f.test(stelle.text))
      for (let k = Math.max(0, von - 1); a < 0 && form && k <= Math.min(z.length - 1, bis + 1); k++) {
        const v = z[k].text.length / stelle.text.length
        if (form.test(z[k].text) && v > 0.55 && v < 1.8 && frei({ absatz: k, start: 0, ende: z[k].text.length, guete: 0 })) a = k
      }
      if (a < 0) return { stelle, vorschlag: leer }
      vergeben.push({ absatz: a, start: 0, ende: z[a].text.length, guete: 0 })
      return { stelle, vorschlag: { absatz: a, bereich: { start: 0, ende: z[a].text.length }, art: 'vermutet', schon: istZitat(z[a].praefix) } }
    }

    const waehle = (funde: Fund[]): Fund | null => {
      const innen = funde.filter((f) => f.absatz >= von && f.absatz <= bis)
      // gleich viele Vorkommen wie im Original: das entsprechende nehmen
      if (nr >= 0 && innen.length === vorkommen.length && frei(innen[nr])) return innen[nr]
      const abstand = (f: Fund) => {
        const p = (vor(z, von, Math.max(von, f.absatz)) + f.start) / Math.max(1, vor(z, von, bis + 1))
        return Math.abs(p - lage) + (f.absatz < von || f.absatz > bis ? 1 : 0) + (1 - f.guete)
      }
      return funde.filter(frei).sort((a, b) => abstand(a) - abstand(b))[0] ?? null
    }
    const ueberall = (m: string, n: number, schwelle: number, rand: number): Fund[] => {
      const out: Fund[] = []
      for (let a = Math.max(0, von - rand); a <= Math.min(z.length - 1, bis + rand); a++) out.push(...suchen(zw[a], m, n, schwelle).map((f) => ({ ...f, absatz: a })))
      return out
    }
    const fertig = (f: Fund, art: 'sicher' | 'vermutet'): { stelle: KursivStelle; vorschlag: Vorschlag } => {
      // Anführungszeichen und Satzzeichen am Rand mitnehmen, wenn sie auch im Original kursiv sind
      const t = z[f.absatz].text
      if (/^[„“”"«‚‘(]/.test(stelle.text) && /[„“”"«‚‘(]/.test(t[f.start - 1] ?? '')) f.start--
      const rand = /[^\p{L}\p{M}\p{N}\s]*$/u.exec(stelle.text.trimEnd())![0]
      for (let k = 0; k < rand.length && /[.,!?…“”"»’)]/.test(t[f.ende] ?? ''); k++) f.ende++
      vergeben.push(f)
      letzte = { quelle: stelle.absatz, absatz: f.absatz }
      return { stelle, vorschlag: { absatz: f.absatz, bereich: { start: f.start, ende: f.ende }, art, schon: istKursiv(f) } }
    }

    // ganzer Absatz kursiv: den ganzen Absatz der Übersetzung
    const ganz = stelle.ende - stelle.start >= q[stelle.absatz].text.length * 0.9
    // 1. gleiches Wort, 2. Glossarbegriff (Schreibweise der Sprache und Varianten)
    const genau = [{ m: muster, n: anzahl }]
    for (const e of varianten.get(muster) ?? []) for (const w of [begriffIn(e, sprache), ...e.varianten, ...Object.values(e.begriffe)]) {
      const m = norm(w ?? '')
      if (m && !genau.some((x) => x.m === m)) genau.push({ m, n: woerter(w ?? '').length })
    }
    const f1 = waehle(genau.flatMap((x) => ueberall(x.m, x.n, 1, 1)).sort((a, b) => a.absatz - b.absatz || a.start - b.start))
    if (f1) return fertig(f1, 'sicher')
    // 3. ähnliche Umschrift
    const f2 = waehle(ueberall(muster, anzahl, 0.74, 1))
    if (f2) return fertig(f2, 'vermutet')
    // freie Übertragungen: dasselbe Wort irgendwo im Text, das nächstgelegene zuerst
    const f3 = waehle(genau.flatMap((x) => ueberall(x.m, x.n, 1, z.length)).sort((a, b) => Math.abs(a.absatz - von) - Math.abs(b.absatz - von)))
    if (f3) return fertig(f3, 'vermutet')
    // 4. Übersetztes: Klammer oder Anführung an derselben Stelle der Reihenfolge
    if (ganz && von === bis && q0 === q1 && z[von].text) {
      const f = { absatz: von, start: 0, ende: z[von].text.length, guete: 0 }
      if (frei(f)) return fertig(f, 'vermutet')
    }
    for (const form of FORMEN) {
      if (!form.innen.test(stelle.text.trim())) continue
      const liste = (t: Zerlegt[], a: number, b: number) => t.slice(a, b + 1).flatMap((x, k) => [...x.text.matchAll(form.alle)].map((m) => ({ absatz: a + k, start: m.index, ende: m.index + m[0].length, guete: 0 })))
      const lq = liste(q, q0, q1), lz = liste(z, von, bis)
      const i = lq.findIndex((f) => f.absatz === stelle.absatz && f.start < stelle.ende && stelle.start < f.ende)
      if (i >= 0 && lq.length === lz.length && frei(lz[i])) return fertig(lz[i], 'vermutet')
    }
    return { stelle, vorschlag: leer }
  })
}

/** Auswahl auf ganze Wörter erweitern und Leerraum am Rand weglassen (sonst ginge _kursiv_ beim Speichern verloren) */
export function anWortgrenzen(text: string, b: Bereich): Bereich | null {
  let { start, ende } = b
  while (start < ende && /\s/.test(text[start])) start++
  while (ende > start && /\s/.test(text[ende - 1])) ende--
  if (start >= ende) return null
  const w = /[\p{L}\p{M}\p{N}]/u
  while (start > 0 && w.test(text[start]) && w.test(text[start - 1])) start--
  while (ende < text.length && w.test(text[ende - 1]) && w.test(text[ende])) ende++
  return { start, ende }
}
