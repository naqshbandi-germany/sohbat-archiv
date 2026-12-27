import Link from '@/components/link'
import { prisma } from '@/lib/prisma'
import { adminNoetig } from '@/lib/auth'
import { SPRACHEN, TEXTE, type Sprache } from '@/lib/i18n'

export const metadata = { title: 'Statistik' }

const ZEITRAUM = { '30': { name: 'Letzte 30 Tage', tage: 30 }, '365': { name: 'Letzte 12 Monate', tage: 365 }, alle: { name: 'Gesamt', tage: 0 } } as const
type Z = keyof typeof ZEITRAUM

const zahl = (n: number) => n.toLocaleString('de-DE')
const sprachName = new Intl.DisplayNames(['de'], { type: 'language' })
const name = (l: string) => (SPRACHEN as readonly string[]).includes(l) ? TEXTE.de.sprachname[l as Sprache] : (() => { try { return sprachName.of(l) ?? l } catch { return l } })()

export default async function Statistik({ searchParams }: PageProps<'/redaktion/statistik'>) {
  await adminNoetig()
  const sp = await searchParams
  const z: Z = typeof sp.z === 'string' && sp.z in ZEITRAUM ? (sp.z as Z) : '30'
  const ab = ZEITRAUM[z].tage ? new Date(Date.now() - ZEITRAUM[z].tage * 864e5) : new Date(0)
  const wo = { tag: { gte: ab } }

  const [jeSprache, jeSohbat, browser, erster, monate] = await Promise.all([
    prisma.zaehler.groupBy({ by: ['art', 'sprache'], where: { ...wo, art: { in: ['SEITE', 'FEHLT', 'PDF'] } }, _sum: { anzahl: true } }),
    prisma.zaehler.groupBy({ by: ['sohbat', 'art', 'sprache'], where: { ...wo, art: { in: ['SEITE', 'PDF'] } }, _sum: { anzahl: true } }),
    prisma.zaehler.groupBy({ by: ['sprache'], where: { ...wo, art: 'BROWSER' }, _sum: { anzahl: true }, orderBy: { _sum: { anzahl: 'desc' } }, take: 12 }),
    prisma.zaehler.findFirst({ orderBy: { tag: 'asc' }, select: { tag: true } }),
    prisma.$queryRaw<{ monat: string; sprache: string; n: bigint }[]>`
      SELECT to_char("tag", 'YYYY-MM') AS monat, "sprache", SUM("anzahl") AS n FROM "Zaehler"
      WHERE "art" = 'SEITE' AND "tag" >= ${new Date(Date.now() - 365 * 864e5)} GROUP BY 1, 2`,
  ])
  const summe = (art: string, l: string) => jeSprache.find((x) => x.art === art && x.sprache === l)?._sum.anzahl ?? 0
  const zeilen = SPRACHEN.map((l) => ({ l, seite: summe('SEITE', l), fehlt: summe('FEHLT', l), pdf: summe('PDF', l) }))
  const gesamt = zeilen.reduce((a, r) => ({ seite: a.seite + r.seite, fehlt: a.fehlt + r.fehlt, pdf: a.pdf + r.pdf }), { seite: 0, fehlt: 0, pdf: 0 })

  // meistgelesene Sohbats
  const proSohbat = new Map<string, { n: number; seite: number; pdf: number; sprachen: Map<string, number> }>()
  for (const x of jeSohbat) {
    const v = proSohbat.get(x.sohbat) ?? { n: 0, seite: 0, pdf: 0, sprachen: new Map() }
    const n = x._sum.anzahl ?? 0
    v.n += n
    if (x.art === 'SEITE') v.seite += n; else v.pdf += n
    v.sprachen.set(x.sprache, (v.sprachen.get(x.sprache) ?? 0) + n)
    proSohbat.set(x.sohbat, v)
  }
  const top = [...proSohbat.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 15)
  const titel = await prisma.fassung.findMany({ where: { sohbatNummer: { in: top.map(([n]) => n) }, status: 'FREIGEGEBEN' }, select: { sohbatNummer: true, sprache: true, titel: true } })
  const titelVon = (n: string) => (titel.find((t) => t.sohbatNummer === n && t.sprache === 'de') ?? titel.find((t) => t.sohbatNummer === n))?.titel ?? n

  // Aufrufe je Monat (immer die letzten 12 Monate)
  const monatsListe = [...new Set(monate.map((m) => m.monat))].sort().reverse()
  const imMonat = (m: string, l: string) => Number(monate.find((x) => x.monat === m && x.sprache === l)?.n ?? 0)
  const browserSumme = browser.reduce((a, b) => a + (b._sum.anzahl ?? 0), 0)

  return (
    <main>
      <h1>Statistik</h1>
      <p className="mut">
        Anonym gezählt: Aufrufe der Leseseite und PDF-Downloads je Sohbat und Sprache, ohne Cookies und ohne IP-Adressen.
        Neuladen in derselben Sitzung zählt nicht doppelt, Suchmaschinen werden so weit möglich herausgefiltert.
        {erster && <> Gezählt wird seit {erster.tag.toLocaleDateString('de-DE', { timeZone: 'UTC' })}.</>}
      </p>
      <nav className="zeitraum">
        {(Object.keys(ZEITRAUM) as Z[]).map((k) => <Link key={k} href={`/redaktion/statistik?z=${k}`} className={k === z ? 'aktiv' : ''}>{ZEITRAUM[k].name}</Link>)}
      </nav>

      <section className="karte">
        <h2>Je Sprache · {ZEITRAUM[z].name}</h2>
        <table className="stat">
          <thead><tr><th>Sprache</th><th>Aufrufe</th><th title="Aufrufe in dieser Sprache, als es die Übersetzung noch nicht gab">davon ohne Übersetzung</th><th>PDF-Downloads</th></tr></thead>
          <tbody>
            {zeilen.map((r) => (
              <tr key={r.l}><td>{name(r.l)}</td><td>{zahl(r.seite)}</td><td>{r.fehlt ? zahl(r.fehlt) : '–'}</td><td>{zahl(r.pdf)}</td></tr>
            ))}
          </tbody>
          <tfoot><tr><td>Gesamt</td><td>{zahl(gesamt.seite)}</td><td>{zahl(gesamt.fehlt)}</td><td>{zahl(gesamt.pdf)}</td></tr></tfoot>
        </table>
        <p className="mut klein">„Ohne Übersetzung“: Jemand hat die Seite in dieser Sprache geöffnet, bekam aber das Original zu sehen. Das zeigt, wo Übersetzungen fehlen.</p>
      </section>

      <section className="karte">
        <h2>Aufrufe je Monat</h2>
        {monatsListe.length ? (
          <div className="stat-scroll">
            <table className="stat">
              <thead><tr><th>Monat</th>{SPRACHEN.map((l) => <th key={l}>{l.toUpperCase()}</th>)}</tr></thead>
              <tbody>
                {monatsListe.map((m) => (
                  <tr key={m}><td>{new Date(m + '-01T00:00:00Z').toLocaleDateString('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</td>{SPRACHEN.map((l) => <td key={l}>{imMonat(m, l) ? zahl(imMonat(m, l)) : '–'}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="mut">Noch keine Aufrufe gezählt.</p>}
      </section>

      <section className="karte">
        <h2>Meistgelesen · {ZEITRAUM[z].name}</h2>
        {top.length ? (
          <table className="stat">
            <thead><tr><th>Sohbat</th><th>Aufrufe</th><th>PDF</th><th>Sprachen</th></tr></thead>
            <tbody>
              {top.map(([n, v]) => (
                <tr key={n}>
                  <td><Link href={`/de/${n}`}>{titelVon(n)}</Link> <small className="mut">{n}</small></td>
                  <td>{zahl(v.seite)}</td><td>{zahl(v.pdf)}</td>
                  <td className="mut">{[...v.sprachen.entries()].sort((a, b) => b[1] - a[1]).map(([l, k]) => `${l.toUpperCase()} ${k}`).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="mut">Noch keine Aufrufe gezählt.</p>}
      </section>

      <section className="karte">
        <h2>Browsersprache der Leser · {ZEITRAUM[z].name}</h2>
        <p className="mut klein">Die im Browser eingestellte Sprache, einmal je Besuch. Hier zeigt sich auch Bedarf an Sprachen, die das Archiv noch nicht hat.</p>
        {browser.length ? (
          <table className="stat">
            <thead><tr><th>Sprache</th><th>Besuche</th><th>Anteil</th><th /></tr></thead>
            <tbody>
              {browser.map((b) => {
                const n = b._sum.anzahl ?? 0
                return <tr key={b.sprache}><td>{name(b.sprache)}</td><td>{zahl(n)}</td><td>{Math.round((n / browserSumme) * 100)} %</td><td className="mut klein">{(SPRACHEN as readonly string[]).includes(b.sprache) ? '' : 'nicht im Archiv'}</td></tr>
              })}
            </tbody>
          </table>
        ) : <p className="mut">Noch keine Besuche gezählt.</p>}
      </section>
    </main>
  )
}
