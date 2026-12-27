import Link from '@/components/link'
import { prisma } from '@/lib/prisma'
import { anmeldungNoetig } from '@/lib/auth'
import { SPRACHEN, TEXTE, datumLang, type Sprache } from '@/lib/i18n'
import { STATUS_NAME as STATUS, darfFreigeben, istAdmin, kenntnisseLesen } from '@/lib/rollen'
import { bewerten, teamLaden } from '@/lib/zuteilung'
import { segen } from '@/components/segen'
import { AutoZuteilen, Zuteilung } from './uebersicht-teile'

export const metadata = { title: 'Übersicht' }

const mitInfos = {
  sohbat: { select: { datum: true, anlass: true, originalsprachen: true } },
  zugeteiltAn: { select: { id: true, name: true } },
  _count: { select: { kommentare: { where: { erledigt: false } } } },
  versionen: { orderBy: { erstelltAm: 'desc' as const }, take: 1, select: { erstelltAm: true, autor: { select: { name: true } } } },
}

export default async function Uebersicht({ searchParams }: PageProps<'/redaktion'>) {
  const b = await anmeldungNoetig()
  const such = await searchParams
  const meine: string[] = istAdmin(b) ? [...SPRACHEN] : [...new Set([...b.sprachen, ...b.chefSprachen])]
  const sprache = typeof such.sprache === 'string' && meine.includes(such.sprache) ? such.sprache : null
  const sprachen = sprache ? [sprache] : meine
  const chefIn = sprachen.filter((l) => darfFreigeben(b, l))

  const [vorgelegt, mir, offen, zuletzt, anzahlSohbats, vorhanden] = await Promise.all([
    prisma.fassung.findMany({ where: { sprache: { in: chefIn }, OR: [{ status: 'ZUR_FREIGABE' }, { korrekturStatus: 'ZUR_FREIGABE' }] }, orderBy: { vorgelegtAm: 'asc' }, include: mitInfos }),
    prisma.fassung.findMany({ where: { zugeteiltAnId: b.id, OR: [{ status: { in: ['ENTWURF', 'IN_PRUEFUNG'] } }, { korrekturStatus: 'IN_PRUEFUNG' }] }, orderBy: { sohbat: { datum: 'asc' } }, include: mitInfos }),
    prisma.fassung.findMany({
      where: { sprache: { in: sprachen }, OR: [{ status: { in: ['ENTWURF', 'IN_PRUEFUNG'] } }, { korrekturStatus: 'IN_PRUEFUNG' }] },
      orderBy: [{ sohbat: { datum: 'desc' } }, { sprache: 'asc' }], include: mitInfos,
    }),
    prisma.fassung.findMany({
      where: { sprache: { in: sprachen }, status: 'FREIGEGEBEN', freigegebenVonId: { not: null } },
      orderBy: { freigegebenAm: 'desc' }, take: 8,
      include: { sohbat: { select: { datum: true } }, freigegebenVon: { select: { name: true } } },
    }),
    prisma.sohbat.count(),
    prisma.fassung.groupBy({ by: ['sprache'], _count: true }),
  ])
  const teams = new Map(await Promise.all(chefIn.map(async (l) => [l, await teamLaden(l)] as const)))
  const admin = istAdmin(b) ? await Promise.all([
    prisma.sohbat.count({ where: { angabenGeprueft: false } }),
    prisma.sohbat.count({ where: { schlagworte: { some: { bestaetigt: false, abgelehnt: false } } } }),
  ]) : null
  const t = TEXTE.de
  const ohneKenntnisse = !Object.keys(kenntnisseLesen((await prisma.benutzer.findUnique({ where: { id: b.id }, select: { kenntnisse: true } }))?.kenntnisse)).length

  type Zeile = (typeof offen)[number]
  const tabelle = (zeilen: Zeile[], zuteilbar: boolean) => (
    <div className="tw">
      <table className="stack offen-tab">
        <thead><tr><th>Sohbat</th><th className="c-spr">Sprache</th><th className="c-st">Status</th><th className="c-an">Zugeteilt an</th><th className="c-kom">Offene Kommentare</th><th className="c-zul">Zuletzt</th></tr></thead>
        <tbody>
          {zeilen.map((f) => (
            <tr key={f.id}>
              <td data-l="Sohbat">
                <Link className="titel" href={`/redaktion/${f.sohbatNummer}/${f.sprache}`} lang={f.sprache} dir={f.sprache === 'ar' ? 'rtl' : undefined}>{segen(f.titel)}</Link>
                <small className="mut"> {datumLang(f.sohbat.datum, 'de')} · {t.anlaesse[f.sohbat.anlass]} · Original {f.sohbat.originalsprachen.map((o) => o.toUpperCase()).join('/')}</small>
              </td>
              <td data-l="Sprache" className="c-spr"><span className="spr-code">{f.sprache.toUpperCase()}</span>{f.maschinell && <span className="pill">Claude</span>}</td>
              <td data-l="Status" className="c-st"><span className={`st st-${f.korrekturStatus ?? f.status}`}>{f.korrekturStatus ? `Korrektur · ${STATUS[f.korrekturStatus]}` : STATUS[f.status]}</span></td>
              <td data-l="Zugeteilt an" className="c-an">
                {zuteilbar && teams.has(f.sprache)
                  ? <Zuteilung fassung={f.id} an={f.zugeteiltAn?.id ?? null} team={bewerten(teams.get(f.sprache)!, f.sprache, f.sohbat.originalsprachen)} />
                  : f.zugeteiltAn?.name ?? <span className="mut">–</span>}
              </td>
              <td data-l="Offene Kommentare" className="zahl c-kom">{f._count.kommentare}</td>
              <td data-l="Zuletzt" className="c-zul">{f.versionen[0] ? <>{f.versionen[0].autor?.name ?? 'Claude'}<small className="mut">{f.versionen[0].erstelltAm.toLocaleDateString('de-DE')}</small></> : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  return (
    <main>
      <h1>Übersicht</h1>
      <div className="rbar">
        <span className="mut">Sprache:</span>
        <Link className={`chip${!sprache ? ' aktiv' : ''}`} href="/redaktion">Alle meine</Link>
        {meine.map((l) => <Link key={l} className={`chip${sprache === l ? ' aktiv' : ''}`} href={`/redaktion?sprache=${l}`}>{t.sprachname[l as Sprache]}</Link>)}
      </div>
      <p className="mut">
        Vorhanden von {anzahlSohbats} Sohbats:{' '}
        {sprachen.map((l) => `${l.toUpperCase()} ${vorhanden.find((v) => v.sprache === l)?._count ?? 0}`).join(' · ')}
      </p>

      {ohneKenntnisse && b.rolle === 'REDAKTEUR' && (
        <Link className="karte admin-hinweis" href="/redaktion/profil">
          <b>Bitte ergänzen:</b> Deine Sprachkenntnisse fehlen noch. Trag sie unter „Mein Profil“ ein, damit dir passende Sohbats zugeteilt werden →
        </Link>
      )}
      {admin && (admin[0] > 0 || admin[1] > 0) && (
        <Link className="karte admin-hinweis" href="/redaktion/sohbats">
          <b>Für Admins:</b> Angaben von {admin[0]} Sohbats ungeprüft, Schlagwort-Vorschläge bei {admin[1]} Sohbats offen →
        </Link>
      )}

      {chefIn.length > 0 && (
        <>
          <h2>Wartet auf deine Freigabe ({vorgelegt.length})</h2>
          {vorgelegt.length === 0 ? <p className="mut">Nichts vorgelegt. Wenn jemand aus deinem Team eine Fassung fertig meldet, steht sie hier.</p> : tabelle(vorgelegt, false)}
        </>
      )}

      {b.rolle === 'REDAKTEUR' && (
        <>
          <h2>Mir zugeteilt ({mir.length})</h2>
          {mir.length === 0 ? <p className="mut">Dir ist gerade nichts zugeteilt.</p> : tabelle(mir, false)}
        </>
      )}

      <div className="zeile kopf">
        <h2>Offene Übersetzungen ({offen.length})</h2>
        {chefIn.length > 0 && <AutoZuteilen sprache={sprache} />}
      </div>
      {offen.length === 0 ? <p className="mut">Nichts offen. Neue Entwürfe von Claude erscheinen hier.</p> : tabelle(offen, chefIn.length > 0)}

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
