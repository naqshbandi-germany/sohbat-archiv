'use client'

import { useActionState } from 'react'
import type { Meldung } from './aktionen'

type Feld = { name: string; label: string; typ?: string; auto?: string; wert?: string; versteckt?: boolean }

/** Einfaches Formular mit Fehlermeldung für Anmeldung und Passwort. */
export function Formular({ aktion, felder, knopf }: { aktion: (m: Meldung, f: FormData) => Promise<Meldung>; felder: Feld[]; knopf: string }) {
  const [meldung, senden, laeuft] = useActionState(aktion, undefined)
  return (
    <form key={meldung?.nr ?? 0} action={senden} className="karte formular">
      {felder.map((f) => f.versteckt
        ? <input key={f.name} type="hidden" name={f.name} value={f.wert} />
        : (
          <label key={f.name} className="feld">
            <span>{f.label}</span>
            <input name={f.name} type={f.typ ?? 'text'} autoComplete={f.auto} defaultValue={f.wert ?? meldung?.werte?.[f.name]} required />
          </label>
        ))}
      {meldung?.fehler && <p className="fehler" role="alert">{meldung.fehler}</p>}
      <button className="btn" disabled={laeuft}>{laeuft ? '…' : knopf}</button>
    </form>
  )
}
