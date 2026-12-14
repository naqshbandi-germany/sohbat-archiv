import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { anmeldungNoetig } from '@/lib/auth'
import { SPRACHEN } from '@/lib/i18n'
import { STUFE_KURZ, STUFE_NAME, kannOriginal, kenntnisseLesen } from '@/lib/rollen'
import { AusTeam, LinkNeu, TeamEinladen } from './formulare'

export const metadata = { title: 'Mein Team' }

export default async function MeinTeam() {
  const ich = await anmeldungNoetig()
  if (ich.rolle !== 'REDAKTEUR' || !ich.chefSprachen.length) redirect(ich.rolle === 'REDAKTEUR' ? '/redaktion' : '/redaktion/benutzer')
  const meine = ich.chefSprachen
  const leute = (await prisma.benutzer.findMany({
    where: { geloescht: false, rolle: 'REDAKTEUR', sprachen: { hasSome: meine } },
    include: { zuteilungen: { where: { status: { not: 'FREIGEGEBEN' }, sprache: { in: meine } }, select: { id: true } } },
  })).sort((a, b) => Number(b.aktiv) - Number(a.aktiv) || a.name.localeCompare(b.name, 'de'))

  return (
    <main>
      <h1>Mein Team</h1>
      <p className="mut">
        Du bist Chefredaktion für <b>{meine.map((l) => l.toUpperCase()).join(', ')}</b>. Hier lädst du Übersetzerinnen und
        Übersetzer in dein Team ein. Zugeteilt und freigegeben wird in der Übersicht.
      </p>
      <div className="b-liste">
        {leute.map((b) => {
          const k = kenntnisseLesen(b.kenntnisse)
          const meineTeams = b.sprachen.filter((l) => meine.includes(l))
          return (
            <div key={b.id} className={`karte b-person${b.aktiv ? '' : ' inaktiv'}`}>
              <div className="b-zeile">
                <span className="b-name"><b>{b.name}</b>{b.id === ich.id && <small className="mut"> (du)</small>}<br /><small className="mut">{b.email}</small></span>
                <span className="b-rolle">
                  {meineTeams.map((l) => <span key={l} className={`pill team${b.chefSprachen.includes(l) ? ' chef' : ''}`}>{l.toUpperCase()}{b.chefSprachen.includes(l) ? ' · Chef' : ''}</span>)}
                </span>
                <span className="b-kenntnis" title="M = Muttersprache, F = fließend, G = gut">
                  {SPRACHEN.filter((l) => k[l] && k[l] !== 'KEINE').map((l) => <span key={l} className={`kn kn-${k[l]}`} title={`${l.toUpperCase()}: ${STUFE_NAME[k[l]!]}`}>{l.toUpperCase()} {STUFE_KURZ[k[l]!]}</span>)}
                  {!Object.keys(k).length && <small className="mut">Sprachkenntnisse fehlen</small>}
                  {!kannOriginal(k) && Object.keys(k).length > 0 && <small className="warn-k">kein DE/EN</small>}
                </span>
                <span className="b-status">
                  {!b.aktiv ? 'Deaktiviert' : b.passwortHash ? `Zuletzt da: ${b.letzteAnmeldung?.toLocaleDateString('de-DE') ?? '–'}` : 'Einladung offen'}
                  {b.zuteilungen.length > 0 && <><br /><small className="mut">{b.zuteilungen.length} zugeteilt</small></>}
                </span>
              </div>
              {b.id !== ich.id && (
                <div className="zeile b-aktionen">
                  {!b.passwortHash && b.aktiv && <LinkNeu id={b.id} />}
                  {meineTeams.filter((l) => !b.chefSprachen.includes(l)).map((l) => <AusTeam key={l} id={b.id} sprache={l} name={b.name} />)}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <TeamEinladen sprachen={meine} />
    </main>
  )
}
