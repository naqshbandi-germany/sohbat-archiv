import Link from '@/components/link'
import { prisma } from '@/lib/prisma'
import { adminNoetig } from '@/lib/auth'
import { TEXTE } from '@/lib/i18n'
import { segen } from '@/components/segen'
import { Sprachstand, SprachstandLegende } from './sprachstand'

export const metadata = { title: 'Sohbats prüfen' }

export default async function SohbatsPruefen({ searchParams }: PageProps<'/redaktion/sohbats'>) {
  await adminNoetig()
  const alle = (await searchParams).alle === '1'
  const t = TEXTE.de
  const liste = await prisma.sohbat.findMany({
    where: alle ? {} : { OR: [{ angabenGeprueft: false }, { schlagworte: { some: { bestaetigt: false, abgelehnt: false } } }] },
    orderBy: { datum: 'desc' },
    include: {
      sprecher: true, ort: true,
      fassungen: { select: { sprache: true, titel: true, status: true } },
      schlagworte: { where: { abgelehnt: false }, select: { bestaetigt: true } },
    },
  })
  return (
    <main>
      <h1>Sohbats prüfen</h1>
      <p className="mut">Angaben (Anlass, Ort, Sprecher, Originalsprache, Video) und die vorgeschlagenen Schlagworte bestätigen.</p>
      <div className="rbar">
        <Link className={`chip${!alle ? ' aktiv' : ''}`} href="/redaktion/sohbats">Noch zu prüfen</Link>
        <Link className={`chip${alle ? ' aktiv' : ''}`} href="/redaktion/sohbats?alle=1">Alle</Link>
        <span className="mut">{liste.length} Sohbats</span>
        <SprachstandLegende />
      </div>
      {liste.length === 0 ? <p className="mut">Alles geprüft.</p> : (
        <div className="tw">
          <table className="stack">
            <thead><tr><th>Datum</th><th>Sohbat</th><th>Angaben</th><th>Schlagworte</th></tr></thead>
            <tbody>
              {liste.map((s) => {
                const f = s.fassungen.find((x) => x.sprache === s.originalsprachen[0]) ?? s.fassungen.find((x) => x.sprache === 'de') ?? s.fassungen[0]
                const offen = s.schlagworte.filter((x) => !x.bestaetigt).length
                const fest = s.schlagworte.length - offen
                return (
                  <tr key={s.nummer}>
                    <td data-l="Datum">
                      <span className={`an an-k a-${s.anlass}`}>{t.anlaesse[s.anlass]}</span><br />
                      <small>{s.datum.toLocaleDateString('de-DE', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}</small>
                    </td>
                    <td data-l="Sohbat">
                      <Link className="titel" href={`/redaktion/sohbats/${s.nummer}`}>{f ? segen(f.titel) : s.nummer}</Link><br />
                      <small className="mut">{s.sprecher.name}{s.ort ? ` · ${s.ort.name}` : ''} · <Sprachstand fassungen={s.fassungen} original={s.originalsprachen} /></small>
                    </td>
                    <td data-l="Angaben">{s.angabenGeprueft ? <span className="st st-FREIGEGEBEN">Geprüft</span> : <span className="st st-ENTWURF">Offen</span>}{s.anlass === 'SONSTIGES' && !s.angabenGeprueft && <small className="mut"><br />Anlass unklar</small>}</td>
                    <td data-l="Schlagworte">{fest} bestätigt{offen > 0 && <>, <b>{offen} Vorschläge</b></>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  )
}
