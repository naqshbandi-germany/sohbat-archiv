import type { Metadata } from 'next'
import Link from '@/components/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { prisma } from '@/lib/prisma'
import { alleEintraege, anzeigeSprache } from '@/lib/archiv'
import { Zaehler } from '@/components/zaehler'
import { SPRACHEN, TEXTE, datumLang, istSprache, richtung, type Sprache } from '@/lib/i18n'
import { SohbatText } from '@/components/sohbat-text'
import { segen } from '@/components/segen'
import { Vorschaubild } from '@/components/vorschaubild'

// Leseseiten werden beim ersten Aufruf erzeugt und dann fertig ausgeliefert, bis sich etwas ändert
// (archivGeaendert in lib/speicher.ts) oder ein Tag vergangen ist (hier muss eine feste Zahl stehen).
export const revalidate = 86400
export function generateStaticParams() {
  return []
}

const laden = cache((nummer: string) =>
  prisma.sohbat.findUnique({
    where: { nummer },
    include: {
      sprecher: true, ort: true,
      fassungen: { where: { status: 'FREIGEGEBEN' } },
      dateien: { where: { art: 'PDF' }, orderBy: { erstelltAm: 'desc' }, select: { id: true, sprache: true, groesse: true, dateiname: true } },
      schlagworte: { where: { bestaetigt: true }, include: { schlagwort: true } },
    },
  }),
)

export async function generateMetadata({ params }: PageProps<'/[lang]/[nummer]'>): Promise<Metadata> {
  const { lang, nummer } = await params
  const s = await laden(nummer)
  if (!s || !istSprache(lang) || !s.fassungen.length) return {}
  const f = s.fassungen.find((x) => x.sprache === lang) ?? s.fassungen[0]
  return {
    title: f.titel,
    description: f.text.replace(/[#>*_]/g, '').slice(0, 160),
    alternates: { languages: Object.fromEntries(s.fassungen.map((x) => [x.sprache, `/${x.sprache}/${nummer}`])) },
  }
}

export default async function Lesen({ params }: PageProps<'/[lang]/[nummer]'>) {
  const { lang, nummer } = await params
  if (!istSprache(lang)) notFound()
  // alleEintraege auch vor notFound: Die Seite trägt dadurch die Marke ARCHIV und erscheint nach der Freigabe sofort
  const [s, alle] = await Promise.all([laden(nummer), alleEintraege()])
  if (!s || !s.fassungen.length) notFound()
  const t = TEXTE[lang]
  const titel = Object.fromEntries(s.fassungen.map((f) => [f.sprache, f.titel]))
  const l = anzeigeSprache({ titel, originalsprachen: s.originalsprachen }, lang)
  const f = s.fassungen.find((x) => x.sprache === l)!
  const pdf = s.dateien.find((d) => d.sprache === l)
  // nur PDFs freigegebener Fassungen anbieten (der Download prüft das ebenfalls)
  const andere = s.dateien.filter((d, i) => d !== pdf && d.sprache && d.sprache !== l && titel[d.sprache] && s.dateien.findIndex((x) => x.sprache === d.sprache) === i)

  const meineTags = s.schlagworte.map((x) => x.schlagwort.slug)
  const aehnlich = alle
    .filter((e) => e.nummer !== s.nummer)
    .map((e) => ({ e, n: e.schlagworte.filter((x) => meineTags.includes(x.slug)).length * 2 + (e.sprecher.slug === s.sprecher.slug ? 0.5 : 0) + (e.anlass === s.anlass ? 0.3 : 0) }))
    .sort((a, b) => b.n - a.n || +b.e.datum - +a.e.datum)
    .slice(0, 4)

  const datum = datumLang(s.datum, lang)
  const zitat = `${s.sprecher.name}: „${f.titel}“, ${t.anlaesse[s.anlass]}${s.ort ? ', ' + s.ort.name : ''}, ${s.datum.getUTCDate()}.${s.datum.getUTCMonth() + 1}.${s.datum.getUTCFullYear()}. Sohbat-Archiv Nr. ${s.nummer}.`

  return (
    <main>
      <Zaehler nummer={s.nummer} lang={lang} gezeigt={l} />
      <p className="back"><Link href={`/${lang}`}>{richtung(lang) === 'rtl' ? '→' : '←'} {t.zurueck}</Link></p>
      <div className="rd">
        <article>
          <div className="meta">
            <span className={`an an-k a-${s.anlass}`}>{t.anlaesse[s.anlass]}{s.anlassZusatz ? ` · ${s.anlassZusatz}` : ''}</span>
            <span>{datum}</span>
            <span>{s.sprecher.name}</span>
            {s.ort && <span>{s.ort.name}</span>}
            <span>{t.original}: {s.originalsprachen.map((o) => t.sprachname[o as Sprache] ?? o).join(', ')}</span>
          </div>
          <h1 lang={l} dir={richtung(l)}>{segen(f.titel)}</h1>
          {l !== lang && <p className="fb">{t.nochNicht(t.sprachname[lang])} · {t.angezeigt(t.sprachname[l as Sprache])}</p>}
          {f.hinweis && <p className="hinweis" lang={l}>{f.hinweis}</p>}
          {/* nur vorhandene Sprachen; fehlende Übersetzungen werden nicht erwähnt */}
          {SPRACHEN.filter((x) => titel[x]).length > 1 && (
            <div className="tabs" role="group" aria-label={t.lesesprache}>
              {SPRACHEN.filter((x) => titel[x]).map((x) => (
                <Link key={x} href={`/${x}/${s.nummer}`} aria-current={x === l ? 'true' : undefined} hrefLang={x}>{t.sprachname[x]}</Link>
              ))}
            </div>
          )}
          <div className="acts">
            {pdf && <a className="btn" href={`/datei/${pdf.id}`} data-pdf={l}>{t.pdf} ({l.toUpperCase()}, {Math.round(pdf.groesse / 1024)} KB)</a>}
            {andere.map((d) => <a key={d.id} className="btn g" href={`/datei/${d.id}`} data-pdf={d.sprache!}>PDF {d.sprache!.toUpperCase()}</a>)}
          </div>
          {s.youtubeUrl && (
            <a className="vid" href={s.youtubeUrl} target="_blank" rel="noopener">
              <Vorschaubild nummer={s.nummer} />
              <svg className="play" viewBox="0 0 68 48" aria-hidden="true"><path d="M66.5 7.7a8.5 8.5 0 0 0-6-6C55.2.3 34 .3 34 .3s-21.2 0-26.5 1.4a8.5 8.5 0 0 0-6 6C.1 13 .1 24 .1 24s0 11 1.4 16.3a8.5 8.5 0 0 0 6 6C12.8 47.7 34 47.7 34 47.7s21.2 0 26.5-1.4a8.5 8.5 0 0 0 6-6C67.9 35 67.9 24 67.9 24s0-11-1.4-16.3z" fill="#e00"/><path d="M45 24 27 14v20z" fill="#fff"/></svg>
              <span className="vl">{t.video}{s.dauerMinuten ? ` · ${s.dauerMinuten} ${t.minuten}` : ''}</span>
            </a>
          )}
          <SohbatText text={f.text} lang={l} />
        </article>
        <aside className="side">
          {s.schlagworte.length > 0 && (
            <section>
              <h2>{t.schlagworte}</h2>
              <div className="tags">{s.schlagworte.map(({ schlagwort: w }) => <Link key={w.slug} className="tag" href={`/${lang}?tag=${w.slug}`}>{w[lang]}</Link>)}</div>
            </section>
          )}
          <section>
            <h2>{t.aehnliche}</h2>
            <ul className="rel">
              {aehnlich.map(({ e }) => (
                <li key={e.nummer}>
                  <Link href={`/${lang}/${e.nummer}`} lang={anzeigeSprache(e, lang)} dir={richtung(anzeigeSprache(e, lang))}>{segen(e.titel[anzeigeSprache(e, lang)])}</Link>
                  <small>{datumLang(e.datum, lang)} · {e.sprecher.name}</small>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2>{t.zitieren}</h2>
            <p className="cite">{zitat}</p>
          </section>
        </aside>
      </div>
    </main>
  )
}
