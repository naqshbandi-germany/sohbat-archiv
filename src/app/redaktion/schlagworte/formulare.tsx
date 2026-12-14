'use client'

import { useActionState } from 'react'
import { ohneReset } from '../sohbats/[nummer]/formulare'
import { alleNeuBerechnen, schlagwortSpeichern, type ListenMeldung } from '../sohbats/aktionen'
import { SPRACHEN, TEXTE, richtung } from '@/lib/i18n'

type S = { id: string; de: string; en: string; tr: string; fr: string; it: string; es: string; ar: string; begriffe: string }
const SPR = SPRACHEN.map((l) => [l, TEXTE.de.sprachname[l]] as const)

function Meldung({ m }: { m: ListenMeldung }) {
  if (m?.fehler) return <p className="fehler" role="alert">{m.fehler}</p>
  if (m?.ok) return <p className="okm" role="status">{m.ok}</p>
  return null
}

export function SchlagwortZeile({ s, anzahl, offen }: { s: S; anzahl: number; offen: number }) {
  const [m, senden, laeuft] = useActionState(schlagwortSpeichern, undefined)
  const neu = !s.id
  return (
    <form onSubmit={ohneReset(senden)} key={neu && m?.ok ? m.nr : undefined} className={`sw-zeile${neu ? ' sw-zeile-neu' : ''}`}>
      <input type="hidden" name="id" value={s.id} />
      {SPR.map(([k, n]) => (
        <label key={k}><span className="sw-l">{n}</span><input name={k} defaultValue={s[k]} placeholder={neu ? n : undefined} required lang={k} dir={richtung(k)} /></label>
      ))}
      <label><span className="sw-l">Suchbegriffe</span><input name="begriffe" defaultValue={s.begriffe} placeholder={neu ? 'z. B. sabr, geduld, patience' : undefined} /></label>
      <span className="sw-zahl">{neu ? '' : <>{anzahl}{offen > 0 && <small className="mut"> +{offen} offen</small>}</>}</span>
      <button className="btn klein g" disabled={laeuft}>{neu ? 'Neu anlegen' : 'Speichern'}</button>
      {(m?.fehler || m?.ok) && <div className="sw-meldung"><Meldung m={m} /></div>}
    </form>
  )
}

export function NeuBerechnen() {
  const [m, senden, laeuft] = useActionState(alleNeuBerechnen, undefined)
  return (
    <form action={senden} className="rbar">
      <button className="btn g" disabled={laeuft}>{laeuft ? 'Berechnet …' : 'Vorschläge für alle Sohbats neu berechnen'}</button>
      <Meldung m={m} />
    </form>
  )
}
