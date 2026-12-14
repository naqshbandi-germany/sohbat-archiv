'use client'

import { SPRACHEN, TEXTE } from '@/lib/i18n'
import { startTransition, useActionState, useState } from 'react'
import { KEINE_ANGABE, OHNE_ORIGINAL, ROLLE_NAME, STUFEN, STUFE_HILFE, STUFE_NAME, kannOriginal, kannZielsprache, type Kenntnisse, type Stufe } from '@/lib/rollen'
import { benachrichtigungenSetzen, benutzerAendern, benutzerAnlegen, benutzerLoeschen, einladungErneuern, kenntnisseSpeichern, type BenutzerMeldung } from './aktionen'

const SPR = SPRACHEN.map((l) => [l, TEXTE.de.sprachname[l]] as const)
type Rolle = keyof typeof ROLLE_NAME

export function Meldung({ m }: { m: BenutzerMeldung }) {
  const [kopiert, setKopiert] = useState(false)
  if (m?.fehler) return <p className="fehler" role="alert">{m.fehler}</p>
  if (m?.ok) return <p className="okm" role="status">{m.ok}</p>
  if (!m?.link) return null
  const voll = typeof window === 'undefined' ? m.link : window.location.origin + m.link
  return (
    <div className="okm">
      {m.gemailt
        ? <>Einladung an {m.fuer} per E-Mail verschickt (7 Tage gültig). Falls sie nicht ankommt, diesen Link selbst schicken:</>
        : <>Einladungslink für {m.fuer} (7 Tage gültig). Bitte selbst per Messenger oder Mail schicken:</>}
      <code className="einl">{voll}</code>
      <button type="button" className="link" onClick={() => navigator.clipboard.writeText(voll).then(() => setKopiert(true))}>{kopiert ? 'Kopiert' : 'Kopieren'}</button>
    </div>
  )
}

/** Sprachkenntnisse und (optional) Sprachteams, eine Zeile pro Sprache. */
export function SprachFelder({ kenntnisse, team, mitTeam }: { kenntnisse: Kenntnisse; team?: Record<string, string>; mitTeam: boolean }) {
  const [k, setK] = useState<Kenntnisse>(kenntnisse)
  const [t, setT] = useState<Record<string, string>>(team ?? {})
  const hinweise: string[] = []
  if (mitTeam) {
    for (const [l, n] of SPR) if (t[l] && !kannZielsprache(k, l)) hinweise.push(`Team ${n}: braucht Muttersprache oder fließend in ${n}.`)
    if (Object.keys(t).length && !kannOriginal(k)) hinweise.push(OHNE_ORIGINAL)
  }
  return (
    <div className="sprachfelder">
      <table className="sprachtab">
        <thead><tr><th>Sprache</th><th>Kenntnisse</th>{mitTeam && <th>Team</th>}</tr></thead>
        <tbody>
          {SPR.map(([l, n]) => (
            <tr key={l}>
              <td>{n}</td>
              <td>
                <select name={`kenntnis_${l}`} value={k[l] ?? ''} aria-label={`Kenntnisse ${n}`} onChange={(e) => setK({ ...k, [l]: (e.target.value || undefined) as Stufe | undefined })}>
                  <option value="">{KEINE_ANGABE}</option>
                  {STUFEN.map((s) => <option key={s} value={s}>{STUFE_NAME[s]}</option>)}
                </select>
              </td>
              {mitTeam && (
                <td>
                  <select name={`team_${l}`} value={t[l] ?? ''} aria-label={`Team ${n}`} onChange={(e) => { const v = { ...t }; if (e.target.value) v[l] = e.target.value; else delete v[l]; setT(v) }}>
                    <option value="">–</option>
                    <option value="MITGLIED">Übersetzer/in</option>
                    <option value="CHEF">Chefredaktion</option>
                  </select>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <details className="sf-hilfe">
        <summary>Was bedeuten die Stufen?</summary>
        <ul>{STUFEN.map((s) => <li key={s}><b>{STUFE_NAME[s]}:</b> {STUFE_HILFE[s]}</li>)}</ul>
        <p>Ins Team einer Sprache gehört, wer sie als Muttersprache oder fließend spricht. Außerdem braucht es mindestens „gut“ in Deutsch oder Englisch, den Sprachen der Originale. Zugeteilt wird nur, wer die Originalsprache der jeweiligen Sohbat versteht.</p>
      </details>
      {hinweise.map((h) => <p key={h} className="warn">{h}</p>)}
    </div>
  )
}

export function NeuerBenutzer({ rollen }: { rollen: Rolle[] }) {
  const [m, senden, laeuft] = useActionState(benutzerAnlegen, undefined)
  const w = m?.fehler ? m.werte : undefined
  return (
    <form key={m?.nr ?? 0} action={senden} className="karte formular">
      <h2>Neue Person einladen</h2>
      <label className="feld"><span>Name (wie er in der Redaktion erscheint)</span><input name="name" required defaultValue={w?.name} /></label>
      <label className="feld"><span>E-Mail-Adresse</span><input name="email" type="email" required defaultValue={w?.email} /></label>
      <RolleUndSprachen rollen={rollen} rolle={(w?.rolle as Rolle) ?? 'REDAKTEUR'} kenntnisse={w?.kenntnisse ?? {}} team={w?.team ?? {}} />
      <Meldung m={m} />
      <button className="btn" disabled={laeuft}>Anlegen und Einladungslink erzeugen</button>
    </form>
  )
}

function RolleUndSprachen(p: { rollen: Rolle[]; rolle: Rolle; kenntnisse: Kenntnisse; team: Record<string, string>; selbst?: boolean }) {
  const [rolle, setRolle] = useState<Rolle>(p.rolle)
  return (
    <>
      <fieldset className="feld"><legend>Rolle</legend>
        {p.selbst ? <><b>{ROLLE_NAME[rolle]}</b> <small className="mut">(die eigene Rolle kann man nicht ändern)</small><input type="hidden" name="rolle" value={rolle} /></> : p.rollen.map((r) => (
          <label key={r} className="opt-r"><input type="radio" name="rolle" value={r} checked={rolle === r} onChange={() => setRolle(r)} /> {ROLLE_NAME[r]}</label>
        ))}
        <small className="mut feld-hilfe">
          {rolle === 'SUPERADMIN' && 'Alles, auch Admins einladen und löschen.'}
          {rolle === 'ADMIN' && 'Alle Sprachen, Angaben, Schlagworte, Redaktion einladen und löschen.'}
          {rolle === 'REDAKTEUR' && 'Übersetzt im Team seiner Sprachen. Die Chefredaktion einer Sprache teilt zu und gibt frei.'}
        </small>
      </fieldset>
      <fieldset className="feld"><legend>Sprachen</legend>
        <SprachFelder kenntnisse={p.kenntnisse} team={p.team} mitTeam={rolle === 'REDAKTEUR'} />
      </fieldset>
    </>
  )
}

export function BenutzerBearbeiten(p: { id: string; rolle: Rolle; rollen: Rolle[]; kenntnisse: Kenntnisse; team: Record<string, string>; aktiv: boolean; selbst: boolean }) {
  const [m, senden, laeuft] = useActionState(benutzerAendern, undefined)
  const w = m?.fehler ? m.werte : undefined
  return (
    <form key={m?.nr ?? 0} action={senden} className="formular b-edit">
      <input type="hidden" name="id" value={p.id} />
      <RolleUndSprachen rollen={p.rollen} rolle={(w?.rolle as Rolle) ?? p.rolle} kenntnisse={w?.kenntnisse ?? p.kenntnisse} team={w?.team ?? p.team} selbst={p.selbst} />
      {!p.selbst && <label className="opt-r"><input type="checkbox" name="aktiv" defaultChecked={p.aktiv} /> aktiv (darf sich anmelden)</label>}
      <Meldung m={m} />
      <div className="zeile">
        <button className="btn g klein" disabled={laeuft}>Speichern</button>
        {!p.selbst && <EinladungKnopf id={p.id} />}
        {!p.selbst && (
          <button className="link gefahr" formAction={benutzerLoeschen} formNoValidate
            onClick={(e) => { if (!confirm('Diese Person löschen? Sie kann sich danach nicht mehr anmelden. Was sie bereits bearbeitet hat, bleibt mit ihrem Namen im Verlauf.')) e.preventDefault() }}>
            Löschen
          </button>
        )}
      </div>
    </form>
  )
}

function EinladungKnopf({ id }: { id: string }) {
  const [m, senden, laeuft] = useActionState(einladungErneuern, undefined)
  return (
    <span className="einl-knopf">
      <button type="button" className="link" disabled={laeuft} onClick={() => { const f = new FormData(); f.set('id', id); startTransition(() => senden(f)) }}>Neuer Einladungslink</button>
      <Meldung m={m} />
    </span>
  )
}

export function MeineKenntnisse({ kenntnisse }: { kenntnisse: Kenntnisse }) {
  const [m, senden, laeuft] = useActionState(kenntnisseSpeichern, undefined)
  return (
    <form key={m?.nr ?? 0} action={senden} className="karte formular">
      <h2>Meine Sprachkenntnisse</h2>
      <p className="mut">Danach richtet sich, welche Sohbats dir zugeteilt werden: Die Originalsprache solltest du mindestens gut verstehen.</p>
      <SprachFelder kenntnisse={kenntnisse} mitTeam={false} />
      <Meldung m={m} />
      <button className="btn" disabled={laeuft}>Speichern</button>
    </form>
  )
}

export function Benachrichtigungen({ an }: { an: boolean }) {
  const [wert, setWert] = useState(an)
  return (
    <div className="karte formular">
      <h2>E-Mail-Benachrichtigungen</h2>
      <label className="opt-r">
        <input type="checkbox" checked={wert} onChange={(e) => { setWert(e.target.checked); startTransition(() => benachrichtigungenSetzen(e.target.checked)) }} />
        Mails bekommen, wenn mir etwas zugeteilt, zurückgegeben oder freigegeben wird und, als Chefredaktion, wenn etwas zur Freigabe vorliegt
      </label>
    </div>
  )
}
