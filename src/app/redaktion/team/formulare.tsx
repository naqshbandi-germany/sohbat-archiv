'use client'

import { startTransition, useActionState } from 'react'
import { TEXTE } from '@/lib/i18n'
import { Meldung, SprachFelder } from '../benutzer/formulare'
import { ausTeamNehmen, teamEinladen, teamLinkNeu } from './aktionen'

export function TeamEinladen({ sprachen }: { sprachen: string[] }) {
  const [m, senden, laeuft] = useActionState(teamEinladen, undefined)
  const w = m?.fehler ? m.werte : undefined
  return (
    <form key={m?.nr ?? 0} action={senden} className="karte formular">
      <h2>Übersetzer/in einladen</h2>
      <label className="feld"><span>Name (wie er in der Redaktion erscheint)</span><input name="name" required defaultValue={w?.name} /></label>
      <label className="feld"><span>E-Mail-Adresse</span><input name="email" type="email" required defaultValue={w?.email} /></label>
      <fieldset className="feld"><legend>In das Team</legend>
        {sprachen.map((l) => (
          <label key={l} className="opt-r">
            <input type="checkbox" name={`team_${l}`} defaultChecked={w ? !!w.team[l] : sprachen.length === 1} /> {TEXTE.de.sprachname[l as keyof typeof TEXTE.de.sprachname]}
          </label>
        ))}
      </fieldset>
      <fieldset className="feld"><legend>Sprachkenntnisse, soweit bekannt</legend>
        <small className="mut feld-hilfe">Nötig sind Muttersprache oder fließend in der Teamsprache und mindestens „gut“ in Deutsch oder Englisch. Die Person kann ihre Angaben später im Profil ändern.</small>
        <SprachFelder kenntnisse={w?.kenntnisse ?? {}} mitTeam={false} />
      </fieldset>
      <Meldung m={m} />
      <button className="btn" disabled={laeuft}>Einladen und Link erzeugen</button>
    </form>
  )
}

export function LinkNeu({ id }: { id: string }) {
  const [m, senden, laeuft] = useActionState(teamLinkNeu, undefined)
  return (
    <span className="einl-knopf">
      <button type="button" className="link" disabled={laeuft} onClick={() => { const f = new FormData(); f.set('id', id); startTransition(() => senden(f)) }}>Neuer Einladungslink</button>
      <Meldung m={m} />
    </span>
  )
}

export function AusTeam({ id, sprache, name }: { id: string; sprache: string; name: string }) {
  return (
    <form action={ausTeamNehmen} className="inline">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="sprache" value={sprache} />
      <button className="link gefahr"
        onClick={(e) => { if (!confirm(`${name} aus dem Team ${sprache.toUpperCase()} nehmen? Offene Zuteilungen in dieser Sprache werden aufgehoben. Das Konto und alle bisherigen Beiträge bleiben.`)) e.preventDefault() }}>
        Aus Team {sprache.toUpperCase()} nehmen
      </button>
    </form>
  )
}
