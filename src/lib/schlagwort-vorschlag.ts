import { prisma } from './prisma'

/**
 * Schlagwort-Vorschläge aus dem Text. Jeder Begriff ist ein Wortanfang („vertrau“ findet „vertrauen“);
 * mit „=“ am Ende nur das ganze Wort („tod=“ findet nicht „today“). Mehrwortbegriffe als Phrase.
 */
const MAX = 6
const MIN_TREFFER = 3
const MIN_DICHTE = 1 // Treffer je 1000 Wörter

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function begriffRegex(begriffe: string[]) {
  const teile = begriffe.map((b) => {
    const ganz = b.endsWith('=')
    const w = esc(b.replace(/=$/, '').trim().toLowerCase())
    return `(?<![\\p{L}\\p{N}])${w}${ganz ? '(?![\\p{L}\\p{N}])' : ''}`
  })
  return new RegExp(teile.join('|'), 'giu')
}

export function treffer(text: string, re: RegExp) {
  return (text.toLowerCase().match(re) ?? []).length
}

type Wort = { id: string; re: RegExp }
type Basis = { woerter: Wort[]; idf: Map<string, number> }

const textOhneZeichen = (t: string) => t.replace(/[#>*_]/g, ' ')

/**
 * Seltenheit je Schlagwort über alle Sohbats: Was in fast jeder Sohbat vorkommt (z. B. „Prophet“),
 * zählt weniger als ein Thema, das nur einzelne Sohbats prägt.
 */
async function basisLaden(): Promise<Basis> {
  const woerter = (await prisma.schlagwort.findMany()).map((s) => ({ id: s.id, re: begriffRegex(s.synonyme) }))
  const texte = await prisma.fassung.findMany({ where: { sprache: { in: ['de', 'en'] } }, select: { sohbatNummer: true, text: true } })
  const proSohbat = new Map<string, string>()
  for (const t of texte) proSohbat.set(t.sohbatNummer, (proSohbat.get(t.sohbatNummer) ?? '') + '\n' + textOhneZeichen(t.text))
  const n = Math.max(1, proSohbat.size)
  const idf = new Map<string, number>()
  for (const w of woerter) {
    let df = 0
    for (const t of proSohbat.values()) if (treffer(t, w.re) >= MIN_TREFFER) df++
    idf.set(w.id, Math.log((n + 1) / (df + 1)))
  }
  return { woerter, idf }
}

/** Berechnet die Vorschläge einer Sohbat neu. Bestätigte und abgelehnte Schlagworte bleiben unberührt. */
export async function vorschlaegeBerechnen(nummer: string, basis?: Basis) {
  basis ??= await basisLaden()
  const fassungen = await prisma.fassung.findMany({ where: { sohbatNummer: nummer, sprache: { in: ['de', 'en'] } }, select: { text: true } })
  if (!fassungen.length) return 0
  const werte = basis.woerter.map((w) => {
    let summe = 0, dichte = 0
    for (const f of fassungen) {
      const text = textOhneZeichen(f.text)
      const n = treffer(text, w.re)
      summe = Math.max(summe, n)
      dichte += (n * 1000) / Math.max(200, text.split(/\s+/).length)
    }
    dichte /= fassungen.length
    return { id: w.id, treffer: summe, dichte, gewicht: dichte * (basis.idf.get(w.id) ?? 1) }
  })
  const vorschlag = werte
    .filter((w) => w.treffer >= MIN_TREFFER && w.dichte >= MIN_DICHTE && w.gewicht > 0.4)
    .sort((a, b) => b.gewicht - a.gewicht)
    .slice(0, MAX)
  const alt = await prisma.sohbatSchlagwort.findMany({ where: { sohbatNummer: nummer } })
  const fest = new Set(alt.filter((a) => a.bestaetigt || a.abgelehnt).map((a) => a.schlagwortId))
  await prisma.$transaction([
    prisma.sohbatSchlagwort.deleteMany({ where: { sohbatNummer: nummer, bestaetigt: false, abgelehnt: false } }),
    ...vorschlag.filter((v) => !fest.has(v.id)).map((v) =>
      prisma.sohbatSchlagwort.create({ data: { sohbatNummer: nummer, schlagwortId: v.id, treffer: v.treffer } })),
    // Trefferzahl auch bei bestätigten und abgelehnten aktualisieren
    ...werte.filter((w) => fest.has(w.id)).map((w) =>
      prisma.sohbatSchlagwort.update({ where: { sohbatNummer_schlagwortId: { sohbatNummer: nummer, schlagwortId: w.id } }, data: { treffer: w.treffer } })),
  ])
  return vorschlag.filter((v) => !fest.has(v.id)).length
}

export async function alleVorschlaegeBerechnen() {
  const basis = await basisLaden()
  const nummern = await prisma.sohbat.findMany({ select: { nummer: true } })
  let n = 0
  for (const s of nummern) n += await vorschlaegeBerechnen(s.nummer, basis)
  return { sohbats: nummern.length, vorschlaege: n }
}
