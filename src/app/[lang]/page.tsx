import Link from 'next/link'
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { alleEintraege, anzeigeSprache, FILTER_SCHLUESSEL, MARKE, passt, volltextSuche, werte, type Eintrag, type Filter } from '@/lib/archiv'
import { SPRACHEN, TEXTE, istSprache, richtung, type Sprache } from '@/lib/i18n'
import { Suchfeld } from '@/components/suchfeld'
import { Sortierung } from '@/components/sortierung'
import { segen } from '@/components/segen'

type Such = Record<string, string | string[] | undefined>
const liste = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? v.split(',') : []).filter(Boolean)

function adresse(lang: string, such: Such, aendern: Record<string, string[] | string | null>) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(such)) if (typeof v === 'string' && v) p.set(k, v)
  for (const [k, v] of Object.entries(aendern)) {
    const s = Array.isArray(v) ? v.join(',') : v
    s ? p.set(k, s) : p.delete(k)
  }
  return `/${lang}${p.size ? '?' + p : ''}`
}

// Ausschnitt mit Markierungen sicher als React-Elemente
function Ausschnitt({ text }: { text: string }) {
  const teile = text.split(new RegExp(`(${MARKE.START}[^${MARKE.ENDE}]*${MARKE.ENDE})`))
  return <>{teile.map((t, i) => t.startsWith(MARKE.START) ? <mark key={i}>{t.slice(1, -1)}</mark> : t)}</>
}

export default async function Archiv({ params, searchParams }: PageProps<'/[lang]'>) {
  const { lang } = await params
  if (!istSprache(lang)) notFound()
  const such = await searchParams
  const t = TEXTE[lang]
  const q = typeof such.q === 'string' ? such.q.trim() : ''
  const nurTitel = such.bereich === 'titel'
  const sort = typeof such.sort === 'string' ? such.sort : 'neu'
  const filter = Object.fromEntries(FILTER_SCHLUESSEL.map((k) => [k, liste(such[k])])) as Filter

  const [alle, treffer] = await Promise.all([alleEintraege(), q ? volltextSuche(q, nurTitel) : Promise.resolve(null)])

  // pro Sohbat der beste Treffer, bevorzugt in der Lesesprache
  const proSohbat = new Map<string, { rang: number; ausschnitt: string | null; sprache: string }>()
  for (const tr of treffer ?? []) {
    const alt = proSohbat.get(tr.nummer)
    const rang = tr.rang + (tr.sprache === lang ? 0.05 : 0)
    if (!alt || rang > alt.rang) proSohbat.set(tr.nummer, { rang, ausschnitt: tr.ausschnitt, sprache: tr.sprache })
  }
  const imSuchsatz = (e: Eintrag) => !treffer || proSohbat.has(e.nummer)

  let ergebnis = alle.filter((e) => imSuchsatz(e) && passt(e, filter))
  if (sort === 'alt') ergebnis = [...ergebnis].reverse()
  if (sort === 'relevanz' && treffer) ergebnis = [...ergebnis].sort((a, b) => proSohbat.get(b.nummer)!.rang - proSohbat.get(a.nummer)!.rang)

  // Filtergruppen mit Anzahl (jeweils ohne die eigene Gruppe gezählt)
  const namen: Record<keyof Filter, (v: string) => string> = {
    sprecher: (v) => alle.find((e) => e.sprecher.slug === v)?.sprecher.name ?? v,
    anlass: (v) => t.anlaesse[v as keyof typeof t.anlaesse] ?? v,
    ort: (v) => alle.find((e) => e.ort?.slug === v)?.ort?.name ?? v,
    original: (v) => t.sprachname[v as Sprache] ?? v,
    verfuegbar: (v) => t.sprachname[v as Sprache] ?? v,
    jahr: (v) => v,
    tag: (v) => alle.flatMap((e) => e.schlagworte).find((s) => s.slug === v)?.name[lang] ?? v,
  }
  const ueberschrift: Record<keyof Filter, string> = {
    sprecher: t.sprecher, anlass: t.anlass, ort: t.ort, original: t.original, verfuegbar: t.uebersetzt, jahr: t.jahr, tag: t.schlagworte,
  }
  const gruppen = FILTER_SCHLUESSEL.map((k) => {
    const zahl = new Map<string, number>()
    for (const e of alle) if (imSuchsatz(e) && passt(e, filter, k)) for (const v of werte(e, k)) zahl.set(v, (zahl.get(v) ?? 0) + 1)
    const alleWerte = [...new Set(alle.flatMap((e) => werte(e, k)))]
    if (k === 'verfuegbar') alleWerte.sort((a, b) => SPRACHEN.indexOf(a as Sprache) - SPRACHEN.indexOf(b as Sprache))
    else if (k === 'jahr') alleWerte.sort().reverse()
    else alleWerte.sort((a, b) => (zahl.get(b) ?? 0) - (zahl.get(a) ?? 0) || namen[k](a).localeCompare(namen[k](b)))
    return { k, werte: alleWerte.map((v) => ({ v, n: zahl.get(v) ?? 0 })) }
  }).filter((g) => g.werte.length > 1 || filter[g.k].length)

  const aktiv = FILTER_SCHLUESSEL.flatMap((k) => filter[k].map((v) => ({ k, v })))
  const umschalten = (k: keyof Filter, v: string) =>
    adresse(lang, such, { [k]: filter[k].includes(v) ? filter[k].filter((x) => x !== v) : [...filter[k], v] })

  const filterListe = (
    <>
      {gruppen.map((g) => (
        <section key={g.k}>
          <h3>{ueberschrift[g.k]}</h3>
          {g.werte.map(({ v, n }) => {
            const an = filter[g.k].includes(v)
            return (
              <Link key={v} href={umschalten(g.k, v)} scroll={false} className={`opt${n || an ? '' : ' zero'}`} aria-pressed={an} rel="nofollow">
                <span className="box" aria-hidden="true">{an ? '✓' : ''}</span><span>{namen[g.k](v)}</span><small>{n}</small>
              </Link>
            )
          })}
        </section>
      ))}
    </>
  )

  return (
    <>
      <div className="top hero-band">
        <div className="hero">
          <h1>{t.titel}</h1>
          <Suspense><Suchfeld platzhalter={t.suche} volltext={t.volltext} nurTitel={t.nurTitel} /></Suspense>
        </div>
      </div>
      <main>
        <div className="cols">
          <aside className="f f-gross" aria-label={t.filter}>{filterListe}</aside>
          <div>
            <div className="rbar">
              <span className="count" aria-live="polite">{t.sohbats(ergebnis.length)}</span>
              <Suspense>
                <Sortierung label="Sortierung" wert={sort} optionen={[['neu', t.neueste], ['alt', t.aelteste], ...(q ? [['relevanz', t.relevanz] as [string, string]] : [])]} />
              </Suspense>
            </div>
            <details className="f f-klein"><summary className="btn g">{t.filter}{aktiv.length ? ` (${aktiv.length})` : ''}</summary>{filterListe}</details>
            {(aktiv.length > 0 || q) && (
              <div className="rbar chips">
                {aktiv.map(({ k, v }) => (
                  <Link key={k + v} className="chip x" href={umschalten(k, v)} scroll={false}><b>{ueberschrift[k]}</b> {namen[k](v)}</Link>
                ))}
                {q && <Link className="chip x" href={adresse(lang, such, { q: null, sort: null })} scroll={false}>„{q}“</Link>}
                <Link className="link" href={`/${lang}`} scroll={false}>{t.zuruecksetzen}</Link>
              </div>
            )}
            <ol className="list">
              {ergebnis.map((e) => {
                const l = anzeigeSprache(e, lang)
                const hit = proSohbat.get(e.nummer)
                return (
                  <li className="it" key={e.nummer}>
                    <div className="dt">
                      <span className={`an a-${e.anlass}`}>{t.anlaesse[e.anlass]}{e.anlassZusatz && <small>{e.anlassZusatz}</small>}</span>
                      <b>{e.datum.getUTCDate()}</b>
                      <span>{lang === 'ar' ? t.monate[e.datum.getUTCMonth()] : t.monate[e.datum.getUTCMonth()].slice(0, 3)} {e.datum.getUTCFullYear()}</span>
                      <span>{t.tage[e.datum.getUTCDay()]}</span>
                    </div>
                    <div>
                      <h2><Link href={`/${lang}/${e.nummer}${q ? '?q=' + encodeURIComponent(q) : ''}`} lang={l} dir={richtung(l)}>{segen(e.titel[l])}</Link></h2>
                      {l !== lang && <p className="fb">{t.nochNicht(t.sprachname[lang])} · {t.angezeigt(t.sprachname[l as Sprache] ?? l)}</p>}
                      <div className="meta">
                        <span>{e.sprecher.name}</span>
                        {e.ort && <span>{e.ort.name}</span>}
                        {e.dauerMinuten && <span>{e.dauerMinuten} {t.minuten}</span>}
                      </div>
                      {hit?.ausschnitt && <p className="snip" lang={hit.sprache} dir={richtung(hit.sprache)}><Ausschnitt text={hit.ausschnitt} /></p>}
                      <div className="row2">
                        <span className="langs">
                          {SPRACHEN.map((x) => (
                            <span key={x} className={`lp${e.titel[x] ? ' ok' : ''}${x === lang ? ' cur' : ''}`} title={`${t.sprachname[x]}${e.titel[x] ? '' : ': ' + t.inArbeit}`}>{x.toUpperCase()}</span>
                          ))}
                        </span>
                        {e.schlagworte.length > 0 && (
                          <span className="tags">{e.schlagworte.map((s) => <Link key={s.slug} className="tag" href={adresse(lang, {}, { tag: [s.slug] })}>{s.name[lang]}</Link>)}</span>
                        )}
                      </div>
                    </div>
                  </li>
                )
              })}
              {ergebnis.length === 0 && <li className="empty">{t.keine} <Link href={`/${lang}`}>{t.zuruecksetzen}</Link></li>}
            </ol>
          </div>
        </div>
      </main>
    </>
  )
}
