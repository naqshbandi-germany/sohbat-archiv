import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Anlass } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { adminNoetig } from '@/lib/auth'
import { SPRACHEN, TEXTE, datumLang } from '@/lib/i18n'
import { begriffRegex } from '@/lib/schlagwort-vorschlag'
import { segen } from '@/components/segen'
import { AngabenFormular, SchlagwortPruefung } from './formulare'

export async function generateMetadata({ params }: PageProps<'/redaktion/sohbats/[nummer]'>) {
  return { title: `Prüfen ${(await params).nummer}` }
}

const STATUS = { ENTWURF: 'Entwurf', IN_PRUEFUNG: 'In Prüfung', FREIGEGEBEN: 'Freigegeben' }

/** Kurze Textstelle um den ersten Treffer, damit man den Vorschlag beurteilen kann. */
function stelle(text: string, re: RegExp) {
  const sauber = text.replace(/[#>*_]/g, '').replace(/\s+/g, ' ')
  re.lastIndex = 0
  const m = re.exec(sauber.toLowerCase())
  if (!m) return null
  const a = Math.max(0, sauber.lastIndexOf(' ', Math.max(0, m.index - 70)))
  const e = sauber.indexOf(' ', Math.min(sauber.length, m.index + m[0].length + 70))
  return {
    vor: (a > 0 ? '… ' : '') + sauber.slice(a, m.index).trimStart(),
    wort: sauber.slice(m.index, m.index + m[0].length),
    nach: sauber.slice(m.index + m[0].length, e < 0 ? undefined : e) + (e < 0 ? '' : ' …'),
  }
}

export default async function SohbatPruefen({ params }: PageProps<'/redaktion/sohbats/[nummer]'>) {
  await adminNoetig()
  const { nummer } = await params
  const [s, sprecher, orte, woerter] = await Promise.all([
    prisma.sohbat.findUnique({
      where: { nummer },
      include: {
        sprecher: true, ort: true,
        fassungen: { select: { sprache: true, titel: true, status: true, text: true, maschinell: true } },
        schlagworte: { include: { schlagwort: true } },
      },
    }),
    prisma.sprecher.findMany({ orderBy: { name: 'asc' } }),
    prisma.ort.findMany({ orderBy: { name: 'asc' } }),
    prisma.schlagwort.findMany({ orderBy: { de: 'asc' } }),
  ])
  if (!s) notFound()
  const t = TEXTE.de
  const haupt = s.fassungen.find((f) => f.sprache === 'de') ?? s.fassungen.find((f) => f.sprache === 'en') ?? s.fassungen[0]
  const zugeordnet = new Set(s.schlagworte.map((x) => x.schlagwortId))
  const eintraege = s.schlagworte
    .sort((a, b) => (b.treffer ?? 0) - (a.treffer ?? 0))
    .map((x) => ({
      id: x.schlagwortId, name: x.schlagwort.de, uebersetzt: [x.schlagwort.en, x.schlagwort.tr, x.schlagwort.fr, x.schlagwort.it].join(' · '),
      treffer: x.treffer, zustand: x.bestaetigt ? 'ja' as const : x.abgelehnt ? 'nein' as const : 'offen' as const,
      stelle: haupt ? stelle(haupt.text, begriffRegex(x.schlagwort.synonyme)) : null,
    }))

  return (
    <main>
      <p className="back"><Link href="/redaktion/sohbats">← Sohbats prüfen</Link></p>
      <h1>{haupt ? segen(haupt.titel) : nummer}</h1>
      <p className="mut">
        Nr. {s.nummer} · {datumLang(s.datum, 'de')} · <Link href={`/de/${s.nummer}`}>Auf der Website</Link>
        {s.youtubeUrl && <> · <a href={s.youtubeUrl} target="_blank" rel="noreferrer">Video</a></>}
      </p>

      <h2>Sprachfassungen</h2>
      <div className="rbar">
        {SPRACHEN.map((l) => {
          const f = s.fassungen.find((x) => x.sprache === l)
          return f
            ? <Link key={l} className="chip" href={`/redaktion/${s.nummer}/${l}`}>{t.sprachname[l]} <span className={`st st-${f.status}`}>{STATUS[f.status]}</span></Link>
            : <span key={l} className="chip zero">{t.sprachname[l]}: fehlt</span>
        })}
      </div>

      <h2>Angaben</h2>
      <AngabenFormular
        nummer={s.nummer}
        werte={{
          datum: s.datum.toISOString().slice(0, 10), anlass: s.anlass, anlassZusatz: s.anlassZusatz ?? '',
          sprecher: s.sprecherId, ort: s.ortId ?? '', originalsprachen: s.originalsprachen,
          youtube: s.youtubeUrl ?? '', dauer: s.dauerMinuten?.toString() ?? '', geprueft: s.angabenGeprueft,
        }}
        anlaesse={Object.values(Anlass).map((a) => ({ wert: a, name: t.anlaesse[a] }))}
        sprecher={sprecher.map((x) => ({ wert: x.id, name: x.name }))}
        orte={orte.map((x) => ({ wert: x.id, name: x.name }))}
        sprachen={SPRACHEN.map((l) => ({ wert: l, name: t.sprachname[l] }))}
        wochentag={s.datum.getUTCDay()}
      />

      <h2>Schlagworte</h2>
      <SchlagwortPruefung
        nummer={s.nummer}
        eintraege={eintraege}
        frei={woerter.filter((w) => !zugeordnet.has(w.id) || eintraege.find((e) => e.id === w.id)?.zustand === 'nein').map((w) => ({ id: w.id, name: w.de }))}
      />
    </main>
  )
}
