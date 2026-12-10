import Link from 'next/link'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { anmeldungNoetig } from '@/lib/auth'
import { SPRACHEN, TEXTE, datumLang } from '@/lib/i18n'
import { segen } from '@/components/segen'

export const metadata = { title: 'Übersicht' }

const STATUS = { ENTWURF: 'Entwurf', IN_PRUEFUNG: 'In Prüfung', FREIGEGEBEN: 'Freigegeben' } as const

export default async function Uebersicht({ searchParams }: PageProps<'/redaktion'>) {
  const b = await anmeldungNoetig()
  const such = await searchParams
  const meine = b.rolle === 'ADMIN' ? [...SPRACHEN] : b.sprachen
  const sprache = typeof such.sprache === 'string' && meine.includes(such.sprache) ? such.sprache : null
  const sprachen = sprache ? [sprache] : meine

  const wo: Prisma.FassungWhereInput = { sprache: { in: sprachen } }
  const [offen, zuletzt, anzahlSohbats, vorhanden] = await Promise.all([
    prisma.fassung.findMany({
      where: { ...wo, status: { in: ['ENTWURF', 'IN_PRUEFUNG'] } },
      orderBy: [{ sohbat: { datum: 'desc' } }, { sprache: 'asc' }],
      include: {
        sohbat: { select: { datum: true, anlass: true } },
        _count: { select: { kommentare: { where: { erledigt: false } } } },
        versionen: { orderBy: { erstelltAm: 'desc' }, take: 1, select: { erstelltAm: true, autor: { select: { name: true } } } },
      },
    }),
    prisma.fassung.findMany({
      where: { ...wo, status: 'FREIGEGEBEN', freigegebenVonId: { not: null } },
      orderBy: { freigegebenAm: 'desc' }, take: 8,
      include: { sohbat: { select: { datum: true } }, freigegebenVon: { select: { name: true } } },
    }),
    prisma.sohbat.count(),
    prisma.fassung.groupBy({ by: ['sprache'], _count: true }),
  ])
  const admin = b.rolle === 'ADMIN' ? await Promise.all([
    prisma.sohbat.count({ where: { angabenGeprueft: false } }),
    prisma.sohbat.count({ where: { schlagworte: { some: { bestaetigt: false, abgelehnt: false } } } }),
  ]) : null
  const t = TEXTE.de

  return (
    <main>
      <h1>Übersicht</h1>
      <div className="rbar">
        <span className="mut">Sprache:</span>
        <Link className={`chip${!sprache ? ' aktiv' : ''}`} href="/redaktion">Alle meine</Link>
        {meine.map((l) => <Link key={l} className={`chip${sprache === l ? ' aktiv' : ''}`} href={`/redaktion?sprache=${l}`}>{t.sprachname[l as keyof typeof t.sprachname]}</Link>)}
      </div>
      <p className="mut">
        Vorhanden von {anzahlSohbats} Sohbats:{' '}
        {sprachen.map((l) => `${l.toUpperCase()} ${vorhanden.find((v) => v.sprache === l)?._count ?? 0}`).join(' · ')}
      </p>

      {admin && (admin[0] > 0 || admin[1] > 0) && (
        <Link className="karte admin-hinweis" href="/redaktion/sohbats">
          <b>Für Admins:</b> Angaben von {admin[0]} Sohbats ungeprüft, Schlagwort-Vorschläge bei {admin[1]} Sohbats offen →
        </Link>
      )}

      <h2>Übersetzungen zu prüfen ({offen.length})</h2>
      {offen.length === 0 ? <p className="mut">Nichts offen. Neue Entwürfe von Claude erscheinen hier.</p> : (
        <div className="tw">
          <table className="stack">
            <thead><tr><th>Sohbat</th><th>Sprache</th><th>Status</th><th>Offene Kommentare</th><th>Zuletzt</th></tr></thead>
            <tbody>
              {offen.map((f) => (
                <tr key={f.id}>
                  <td data-l="Sohbat">
                    <Link className="titel" href={`/redaktion/${f.sohbatNummer}/${f.sprache}`}>{segen(f.titel)}</Link>
                    <small className="mut"> {datumLang(f.sohbat.datum, 'de')} · {t.anlaesse[f.sohbat.anlass]}</small>
                  </td>
                  <td data-l="Sprache">{f.sprache.toUpperCase()}{f.maschinell && <span className="pill">Claude</span>}</td>
                  <td data-l="Status"><span className={`st st-${f.status}`}>{STATUS[f.status]}</span></td>
                  <td data-l="Offene Kommentare" className="zahl">{f._count.kommentare}</td>
                  <td data-l="Zuletzt">{f.versionen[0] ? `${f.versionen[0].autor?.name ?? 'Claude'}, ${f.versionen[0].erstelltAm.toLocaleDateString('de-DE')}` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Zuletzt freigegeben</h2>
      {zuletzt.length === 0 ? <p className="mut">Noch keine Freigaben in der Redaktion.</p> : (
        <ul className="rel">
          {zuletzt.map((f) => (
            <li key={f.id}>
              <Link href={`/redaktion/${f.sohbatNummer}/${f.sprache}`}>{segen(f.titel)}</Link>
              <small>{f.sprache.toUpperCase()} · freigegeben von {f.freigegebenVon?.name} am {f.freigegebenAm?.toLocaleDateString('de-DE')}</small>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
