'use client'

import { useActionState, useState } from 'react'
import { benutzerAnlegen, einladungErneuern, type BenutzerMeldung } from './aktionen'

const SPR = [['de', 'Deutsch'], ['en', 'Englisch'], ['tr', 'Türkisch'], ['fr', 'Französisch'], ['it', 'Italienisch']]

function LinkAnzeige({ m }: { m: BenutzerMeldung }) {
  const [kopiert, setKopiert] = useState(false)
  if (!m?.link) return m?.fehler ? <p className="fehler" role="alert">{m.fehler}</p> : null
  const voll = typeof window === 'undefined' ? m.link : window.location.origin + m.link
  return (
    <div className="okm">
      Einladungslink für {m.fuer} (7 Tage gültig). Bitte selbst per Messenger oder Mail schicken:
      <code className="einl">{voll}</code>
      <button type="button" className="link" onClick={() => navigator.clipboard.writeText(voll).then(() => setKopiert(true))}>{kopiert ? 'Kopiert' : 'Kopieren'}</button>
    </div>
  )
}

export function NeuerBenutzer() {
  const [m, senden, laeuft] = useActionState(benutzerAnlegen, undefined)
  return <NeuForm key={m?.nr ?? 0} m={m} senden={senden} laeuft={laeuft} />
}

function NeuForm({ m, senden, laeuft }: { m: BenutzerMeldung; senden: (f: FormData) => void; laeuft: boolean }) {
  const w = m?.fehler ? m.werte : undefined
  const [rolle, setRolle] = useState(w?.rolle ?? 'REDAKTEUR')
  return (
    <form action={senden} className="karte formular">
      <h2>Neue Person einladen</h2>
      <label className="feld"><span>Name (wie er in der Redaktion erscheint)</span><input name="name" required defaultValue={w?.name} /></label>
      <label className="feld"><span>E-Mail-Adresse</span><input name="email" type="email" required defaultValue={w?.email} /></label>
      <fieldset className="feld"><legend>Rolle</legend>
        <label className="opt-r"><input type="radio" name="rolle" value="REDAKTEUR" checked={rolle === 'REDAKTEUR'} onChange={() => setRolle('REDAKTEUR')} /> Redakteur/in bzw. Übersetzer/in</label>
        <label className="opt-r"><input type="radio" name="rolle" value="ADMIN" checked={rolle === 'ADMIN'} onChange={() => setRolle('ADMIN')} /> Admin (alle Sprachen, Benutzerverwaltung)</label>
      </fieldset>
      {rolle === 'REDAKTEUR' && (
        <fieldset className="feld"><legend>Sprachen, die sie/er prüfen und freigeben darf</legend>
          <div className="spr">{SPR.map(([k, n]) => <label key={k} className="opt-r"><input type="checkbox" name="sprachen" value={k} defaultChecked={w?.sprachen.includes(k)} /> {n}</label>)}</div>
        </fieldset>
      )}
      <LinkAnzeige m={m} />
      <button className="btn" disabled={laeuft}>Anlegen und Einladungslink erzeugen</button>
    </form>
  )
}

export function EinladungKnopf({ id }: { id: string }) {
  const [m, senden, laeuft] = useActionState(einladungErneuern, undefined)
  return (
    <form action={senden}>
      <input type="hidden" name="id" value={id} />
      <button className="link" disabled={laeuft}>Neuer Einladungslink</button>
      <LinkAnzeige m={m} />
    </form>
  )
}
