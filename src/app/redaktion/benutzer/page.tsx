import { prisma } from '@/lib/prisma'
import { adminNoetig } from '@/lib/auth'
import { SPRACHEN } from '@/lib/i18n'
import { ROLLE_NAME, STUFE_KURZ, STUFE_NAME, darfVerwalten, kannQuelle, kenntnisseLesen } from '@/lib/rollen'
import { BenutzerBearbeiten, NeuerBenutzer } from './formulare'

export const metadata = { title: 'Benutzer' }

const RANG = { SUPERADMIN: 0, ADMIN: 1, REDAKTEUR: 2 }

export default async function Benutzer() {
  const ich = await adminNoetig()
  const alle = (await prisma.benutzer.findMany({
    where: { geloescht: false },
    include: { _count: { select: { zuteilungen: { where: { status: { not: 'FREIGEGEBEN' } } } } } },
  })).sort((a, b) => Number(b.aktiv) - Number(a.aktiv) || RANG[a.rolle] - RANG[b.rolle] || a.name.localeCompare(b.name, 'de'))
  const rollen = ich.rolle === 'SUPERADMIN' ? (['REDAKTEUR', 'ADMIN', 'SUPERADMIN'] as const) : (['REDAKTEUR'] as const)

  return (
    <main>
      <h1>Benutzer</h1>
      <p className="mut">
        <b>Super-Admins</b> verwalten alle, auch Admins. <b>Admins</b> sehen alles und laden die Redaktion ein.
        In der <b>Redaktion</b> hat jede Sprache ein Team: Übersetzerinnen und Übersetzer bearbeiten und legen vor,
        die <b>Chefredaktion</b> teilt Sohbats zu und gibt frei.
      </p>
      <div className="b-liste">
        {alle.map((b) => {
          const k = kenntnisseLesen(b.kenntnisse)
          const team = Object.fromEntries(b.sprachen.map((l) => [l, b.chefSprachen.includes(l) ? 'CHEF' : 'MITGLIED']))
          const kannAendern = b.id === ich.id || darfVerwalten(ich, b)
          const keinOriginal = b.rolle === 'REDAKTEUR' && !kannQuelle(k, 'de') && !kannQuelle(k, 'en')
          return (
            <details key={b.id} className={`karte b-person${b.aktiv ? '' : ' inaktiv'}`}>
              <summary>
                <span className="b-name"><b>{b.name}</b>{b.id === ich.id && <small className="mut"> (du)</small>}<br /><small className="mut">{b.email}</small></span>
                <span className="b-rolle">
                  <span className="pill">{ROLLE_NAME[b.rolle]}</span>
                  {b.rolle === 'REDAKTEUR' && b.sprachen.map((l) => <span key={l} className={`pill team${b.chefSprachen.includes(l) ? ' chef' : ''}`}>{l.toUpperCase()}{b.chefSprachen.includes(l) ? ' · Chef' : ''}</span>)}
                </span>
                <span className="b-kenntnis" title="M = Muttersprache, F = fließend, G = gut">
                  {SPRACHEN.filter((l) => k[l]).map((l) => <span key={l} className={`kn kn-${k[l]}`} title={`${l.toUpperCase()}: ${STUFE_NAME[k[l]!]}`}>{l.toUpperCase()} {STUFE_KURZ[k[l]!]}</span>)}
                  {!Object.keys(k).length && <small className="mut">Sprachkenntnisse fehlen</small>}
                  {keinOriginal && <small className="warn-k">kein DE/EN</small>}
                </span>
                <span className="b-status">
                  {!b.aktiv ? 'Deaktiviert' : b.passwortHash ? `Zuletzt da: ${b.letzteAnmeldung?.toLocaleDateString('de-DE') ?? '–'}` : 'Einladung offen'}
                  {b._count.zuteilungen > 0 && <><br /><small className="mut">{b._count.zuteilungen} zugeteilt</small></>}
                </span>
              </summary>
              {kannAendern
                ? <BenutzerBearbeiten id={b.id} rolle={b.rolle} rollen={[...rollen]} kenntnisse={k} team={team} aktiv={b.aktiv} selbst={b.id === ich.id} />
                : <p className="mut">Admins kann nur ein Super-Admin ändern.</p>}
            </details>
          )
        })}
      </div>
      <NeuerBenutzer rollen={[...rollen]} />
    </main>
  )
}
