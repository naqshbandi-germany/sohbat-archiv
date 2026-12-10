'use client'

import { startTransition, useActionState, useState, useTransition, type FormEvent } from 'react'
import { alleVorschlaegeAnnehmen, angabenSpeichern, schlagwortSetzen, vorschlaegeNeu } from '../aktionen'

type Option = { wert: string; name: string }
type Werte = {
  datum: string; anlass: string; anlassZusatz: string; sprecher: string; ort: string
  originalsprachen: string[]; youtube: string; dauer: string; geprueft: boolean
}

/** Absenden ohne das automatische Zurücksetzen des Formulars (Eingaben bleiben bei Fehlern stehen). */
export const ohneReset = (senden: (f: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault()
  const f = new FormData(e.currentTarget)
  startTransition(() => senden(f))
}

const TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']

export function AngabenFormular(p: { nummer: string; werte: Werte; anlaesse: Option[]; sprecher: Option[]; orte: Option[]; sprachen: Option[]; wochentag: number }) {
  const [m, senden, laeuft] = useActionState(angabenSpeichern, undefined)
  const [sprecher, setSprecher] = useState(p.werte.sprecher)
  const [ort, setOrt] = useState(p.werte.ort)
  const [datum, setDatum] = useState(p.werte.datum)
  const tag = datum ? TAGE[new Date(`${datum}T00:00:00Z`).getUTCDay()] : ''
  return (
    <form onSubmit={ohneReset(senden)} className="karte formular angaben">
      <input type="hidden" name="nummer" value={p.nummer} />
      <div className="zwei">
        <label className="feld"><span>Datum {tag && <small className="mut">({tag})</small>}</span>
          <input type="date" name="datum" value={datum} onChange={(e) => setDatum(e.target.value)} required /></label>
        <label className="feld"><span>Anlass</span>
          <select name="anlass" defaultValue={p.werte.anlass}>{p.anlaesse.map((a) => <option key={a.wert} value={a.wert}>{a.name}</option>)}</select></label>
      </div>
      <label className="feld"><span>Genauer Anlass <small className="mut">(optional, z. B. „Eid ul-Adha 1447“, „Laylat al-Qadr“, „Wintercamp Tag 3“)</small></span>
        <input name="anlassZusatz" defaultValue={p.werte.anlassZusatz} /></label>
      <div className="zwei">
        <label className="feld"><span>Sprecher</span>
          <select name="sprecher" value={sprecher} onChange={(e) => setSprecher(e.target.value)}>
            {p.sprecher.map((a) => <option key={a.wert} value={a.wert}>{a.name}</option>)}
            <option value="neu">Neuer Sprecher …</option>
          </select>
          {sprecher === 'neu' && <input name="neuerSprecher" placeholder="Name, z. B. Sheikh …" aria-label="Name des neuen Sprechers" autoFocus />}
        </label>
        <label className="feld"><span>Ort</span>
          <select name="ort" value={ort} onChange={(e) => setOrt(e.target.value)}>
            <option value="">– unbekannt –</option>
            {p.orte.map((a) => <option key={a.wert} value={a.wert}>{a.name}</option>)}
            <option value="neu">Neuer Ort …</option>
          </select>
          {ort === 'neu' && <input name="neuerOrt" placeholder="z. B. Sufi-Zentrum Berlin" aria-label="Name des neuen Ortes" autoFocus />}
        </label>
      </div>
      <fieldset className="feld"><legend>Originalsprache <small className="mut">(bei zweisprachigen Sohbats beide)</small></legend>
        <div className="spr">{p.sprachen.map((l) => <label key={l.wert} className="opt-r"><input type="checkbox" name="originalsprachen" value={l.wert} defaultChecked={p.werte.originalsprachen.includes(l.wert)} /> {l.name}</label>)}</div>
      </fieldset>
      <div className="zwei">
        <label className="feld"><span>YouTube-Link</span><input name="youtube" type="url" defaultValue={p.werte.youtube} placeholder="https://youtu.be/…" /></label>
        <label className="feld"><span>Dauer in Minuten</span><input name="dauer" inputMode="numeric" defaultValue={p.werte.dauer} /></label>
      </div>
      <label className="opt-r geprueft"><input type="checkbox" name="geprueft" defaultChecked={p.werte.geprueft} /> <b>Angaben geprüft</b> <small className="mut">(der Import überschreibt sie dann nicht mehr)</small></label>
      {m?.fehler && <p className="fehler" role="alert">{m.fehler}</p>}
      {m?.ok && <p className="okm" role="status">{m.ok}</p>}
      <div><button className="btn" disabled={laeuft}>{laeuft ? 'Speichert …' : 'Speichern'}</button></div>
    </form>
  )
}

type Eintrag = {
  id: string; name: string; uebersetzt: string; treffer: number | null; zustand: 'ja' | 'nein' | 'offen'
  stelle: { vor: string; wort: string; nach: string } | null
}

export function SchlagwortPruefung({ nummer, eintraege, frei }: { nummer: string; eintraege: Eintrag[]; frei: { id: string; name: string }[] }) {
  const [laeuft, starte] = useTransition()
  const [neu, setNeu] = useState('')
  const offen = eintraege.filter((e) => e.zustand === 'offen')
  const ja = eintraege.filter((e) => e.zustand === 'ja')
  const nein = eintraege.filter((e) => e.zustand === 'nein')

  const zeile = (e: Eintrag) => (
    <li key={e.id} className={`sw sw-${e.zustand}`}>
      <div className="sw-kopf">
        <b>{e.name}</b>
        {e.treffer != null && <small className="mut">{e.treffer}× im Text</small>}
        <span className="platz" />
        {e.zustand !== 'ja' && <button className="btn klein" disabled={laeuft} onClick={() => starte(() => schlagwortSetzen(nummer, e.id, 'ja'))} aria-label={`${e.name} bestätigen`}>✓ Passt</button>}
        {e.zustand !== 'nein' && <button className="btn g klein" disabled={laeuft} onClick={() => starte(() => schlagwortSetzen(nummer, e.id, 'nein'))} aria-label={`${e.name} ablehnen`}>{e.zustand === 'ja' ? 'Entfernen' : '✕ Passt nicht'}</button>}
      </div>
      <small className="mut">{e.uebersetzt}</small>
      {e.stelle && e.zustand === 'offen' && <p className="sw-stelle">{e.stelle.vor}<mark>{e.stelle.wort}</mark>{e.stelle.nach}</p>}
    </li>
  )

  return (
    <div className="karte">
      <div className="sw-leiste">
        <span><b>{offen.length}</b> Vorschläge · <b>{ja.length}</b> bestätigt</span>
        <span className="platz" />
        {offen.length > 0 && <button className="btn klein" disabled={laeuft} onClick={() => starte(() => alleVorschlaegeAnnehmen(nummer))}>Alle Vorschläge übernehmen</button>}
        <button className="btn g klein" disabled={laeuft} onClick={() => starte(() => vorschlaegeNeu(nummer))}>Neu vorschlagen</button>
      </div>
      {offen.length > 0 && <><h3>Vorschläge aus dem Text</h3><ul className="sw-liste">{offen.map(zeile)}</ul></>}
      {ja.length > 0 && <><h3>Bestätigt (öffentlich sichtbar)</h3><ul className="sw-liste">{ja.map(zeile)}</ul></>}
      {offen.length + ja.length === 0 && <p className="mut">Noch keine Schlagworte.</p>}
      <div className="sw-neu">
        <select value={neu} onChange={(e) => setNeu(e.target.value)} aria-label="Schlagwort hinzufügen">
          <option value="">Schlagwort hinzufügen …</option>
          {frei.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <button className="btn g klein" disabled={!neu || laeuft} onClick={() => starte(async () => { await schlagwortSetzen(nummer, neu, 'ja'); setNeu('') })}>Hinzufügen</button>
        <a className="link" href="/redaktion/schlagworte">Liste bearbeiten</a>
      </div>
      {nein.length > 0 && (
        <details className="sw-abgelehnt"><summary>Abgelehnt ({nein.length})</summary><ul className="sw-liste">{nein.map(zeile)}</ul></details>
      )}
    </div>
  )
}
