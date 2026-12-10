'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import type { FassungStatus } from '@prisma/client'
import { freigeben, kommentarErledigt, kommentarNeu, speichern, zurueckziehen, type Ergebnis } from './aktionen'

type Kommentar = { id: string; zitat: string | null; absatz: number | null; text: string; autor: string; erledigt: boolean; datum: string }
type Props = {
  fassungId: string; nummer: string; sprache: string; sprachname: string; darf: boolean
  status: FassungStatus; maschinell: boolean; stand: string; titel: string; absaetze: string[]
  quelle: { sprache: string; sprachname: string; titel: string; absaetze: string[] } | null
  kommentare: Kommentar[]; versionen: { id: string; wer: string; wann: string }[]
  freigabe: string | null; andere: { sprache: string; status: FassungStatus }[]
}

const STATUS = { ENTWURF: 'Entwurf', IN_PRUEFUNG: 'In Prüfung', FREIGEGEBEN: 'Freigegeben' }
const glatt = (s: string) => s.replace(/[*_#>]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Ordnet einen Kommentar dem Absatz zu, in dem die kommentierte Stelle steht. */
function absatzVon(k: Kommentar, absaetze: string[]): number | null {
  if (k.absatz != null) return Math.min(k.absatz, absaetze.length - 1)
  if (!k.zitat) return null
  const z = glatt(k.zitat).slice(0, 60)
  if (!z) return null
  const i = absaetze.findIndex((a) => glatt(a).includes(z))
  return i >= 0 ? i : null
}

function Absatzfeld({ wert, onChange, gesperrt, label }: { wert: string; onChange: (v: string) => void; gesperrt: boolean; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  // Höhe an den Inhalt anpassen (für Browser ohne field-sizing)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 2 + 'px'
  }, [wert])
  return <textarea ref={ref} className="abs" value={wert} onChange={(e) => onChange(e.target.value)} readOnly={gesperrt} aria-label={label} rows={2} />
}

export function Editor(p: Props) {
  const [titel, setTitel] = useState(p.titel)
  const [absaetze, setAbsaetze] = useState(p.absaetze)
  const [stand, setStand] = useState(p.stand)
  const [status, setStatus] = useState(p.status)
  const [meldung, setMeldung] = useState<{ art: 'ok' | 'fehler'; text: string } | null>(null)
  const [laeuft, starte] = useTransition()
  const [quelleZeigen, setQuelleZeigen] = useState(true)
  const [erledigteZeigen, setErledigteZeigen] = useState(false)
  const [neuerKommentar, setNeuerKommentar] = useState<{ absatz: number; text: string } | null>(null)

  const text = absaetze.join('\n\n')
  const [gespeichert, setGespeichert] = useState({ titel: p.titel, text: p.absaetze.join('\n\n') })
  const ungespeichert = titel !== gespeichert.titel || text !== gespeichert.text

  // Kommentare je Absatz
  const zuordnung = useMemo(() => {
    const m = new Map<number | null, Kommentar[]>()
    for (const k of p.kommentare) {
      if (k.erledigt && !erledigteZeigen) continue
      const i = absatzVon(k, absaetze)
      m.set(i, [...(m.get(i) ?? []), k])
    }
    return m
  }, [p.kommentare, absaetze, erledigteZeigen])
  const offen = p.kommentare.filter((k) => !k.erledigt).length

  // Warnung beim Verlassen mit ungespeicherten Änderungen
  useEffect(() => {
    const warnen = (e: BeforeUnloadEvent) => { if (ungespeichert) e.preventDefault() }
    window.addEventListener('beforeunload', warnen)
    return () => window.removeEventListener('beforeunload', warnen)
  }, [ungespeichert])

  function auswerten(r: Ergebnis, ok: string) {
    if (r.ok) { setStand(r.stand); setMeldung({ art: 'ok', text: ok }) } else setMeldung({ art: 'fehler', text: r.fehler })
    return r.ok
  }

  function sichern(danach?: (stand: string) => Promise<void>) {
    starte(async () => {
      const r = await speichern(p.fassungId, stand, titel, text)
      if (!auswerten(r, 'Gespeichert.') || !r.ok) return
      setGespeichert({ titel, text })
      if (status === 'ENTWURF') setStatus('IN_PRUEFUNG')
      if (danach) await danach(r.stand)
    })
  }

  // Strg+S speichert
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (p.darf) sichern() }
    }
    window.addEventListener('keydown', taste)
    return () => window.removeEventListener('keydown', taste)
  })

  function freigabe() {
    if (offen > 0 && !confirm(`Es gibt noch ${offen} offene Kommentare. Trotzdem freigeben?`)) return
    sichern(async (neuerStand) => {
      const r = await freigeben(p.fassungId, neuerStand)
      if (auswerten(r, 'Freigegeben. Die Fassung ist jetzt auf der Website.')) setStatus('FREIGEGEBEN')
    })
  }

  const kommentarKarte = (k: Kommentar) => (
    <div key={k.id} className={`kom${k.erledigt ? ' erl' : ''}${k.autor === 'Claude' ? ' claude' : ''}`}>
      <div className="kom-kopf"><b>{k.autor}</b><small>{k.datum}</small></div>
      {k.zitat && <q>{k.zitat}</q>}
      <p>{k.text}</p>
      {p.darf && (
        <button className="link" disabled={laeuft} onClick={() => starte(() => kommentarErledigt(k.id, !k.erledigt))}>
          {k.erledigt ? 'Wieder öffnen' : 'Erledigt'}
        </button>
      )}
    </div>
  )

  const ohneAbsatz = zuordnung.get(null) ?? []

  return (
    <div className="ed">
      <div className="ed-leiste">
        <span className={`st st-${status}`}>{STATUS[status]}</span>
        {p.maschinell && <span className="pill">Übersetzung von Claude</span>}
        <span className="mut">{p.sprachname}</span>
        {ungespeichert && <span className="ungesp">Nicht gespeichert</span>}
        <span className="mut">Offene Kommentare: {offen}</span>
        <span className="platz" />
        {p.quelle && <button className="btn g" onClick={() => setQuelleZeigen(!quelleZeigen)}>{quelleZeigen ? 'Original ausblenden' : 'Original zeigen'}</button>}
        <button className="btn g" onClick={() => setErledigteZeigen(!erledigteZeigen)}>{erledigteZeigen ? 'Erledigte ausblenden' : 'Erledigte zeigen'}</button>
        {p.darf && <button className="btn g" disabled={laeuft || !ungespeichert} onClick={() => sichern()}>Speichern</button>}
        {p.darf && status !== 'FREIGEGEBEN' && <button className="btn" disabled={laeuft} onClick={freigabe}>Freigeben</button>}
        {p.darf && status === 'FREIGEGEBEN' && (
          <button className="btn g" disabled={laeuft} onClick={() => starte(async () => { if (auswerten(await zurueckziehen(p.fassungId), 'Von der Website genommen.')) setStatus('IN_PRUEFUNG') })}>Zurückziehen</button>
        )}
        {status === 'FREIGEGEBEN' && <Link className="link" href={`/${p.sprache}/${p.nummer}`}>Auf der Website ansehen</Link>}
      </div>
      {meldung && <p className={meldung.art === 'ok' ? 'okm' : 'fehler'} role="status">{meldung.text}</p>}
      {!p.darf && <p className="hinweis-box">Nur lesen: Diese Sprache ist dir nicht zugeordnet.</p>}
      {p.absaetze.length && p.quelle && Math.abs(p.quelle.absaetze.length - p.absaetze.length) > 2 && (
        <p className="hinweis-box">Original und Übersetzung haben unterschiedlich viele Absätze ({p.quelle.absaetze.length} / {p.absaetze.length}); die Gegenüberstellung ist dann nur ungefähr.</p>
      )}

      <div className={`ed-gitter${quelleZeigen && p.quelle ? '' : ' ohne-quelle'}`}>
        {quelleZeigen && p.quelle && <div className="ed-kopf">Original ({p.quelle.sprachname})</div>}
        <div className="ed-kopf">{p.sprachname}</div>
        <div className="ed-kopf">Kommentare</div>

        {quelleZeigen && p.quelle && <div className="quelle titelzeile" lang={p.quelle.sprache}>{p.quelle.titel}</div>}
        <input className="titel-feld" value={titel} onChange={(e) => setTitel(e.target.value)} readOnly={!p.darf} aria-label="Titel" lang={p.sprache} />
        <div className="kom-spalte">{ohneAbsatz.map(kommentarKarte)}</div>

        {absaetze.map((a, i) => (
          <div className="zeile" key={i}>
            {quelleZeigen && p.quelle && <div className="quelle" lang={p.quelle.sprache}><span className="nr">{i + 1}</span>{p.quelle.absaetze[i] ?? ''}</div>}
            <div lang={p.sprache}>
              <Absatzfeld wert={a} gesperrt={!p.darf} label={`Absatz ${i + 1}`} onChange={(v) => setAbsaetze((alt) => alt.map((x, j) => (j === i ? v : x)))} />
            </div>
            <div className="kom-spalte">
              {(zuordnung.get(i) ?? []).map(kommentarKarte)}
              {p.darf && (neuerKommentar?.absatz === i ? (
                <div className="kom neu">
                  <textarea autoFocus value={neuerKommentar.text} onChange={(e) => setNeuerKommentar({ absatz: i, text: e.target.value })} aria-label="Neuer Kommentar" rows={3} />
                  <div className="acts">
                    <button className="btn" disabled={laeuft || !neuerKommentar.text.trim()} onClick={() => starte(async () => { await kommentarNeu(p.fassungId, i, neuerKommentar.text); setNeuerKommentar(null) })}>Kommentieren</button>
                    <button className="link" onClick={() => setNeuerKommentar(null)}>Abbrechen</button>
                  </div>
                </div>
              ) : <button className="kom-plus" onClick={() => setNeuerKommentar({ absatz: i, text: '' })} aria-label={`Kommentar zu Absatz ${i + 1}`}>+ Kommentar</button>)}
            </div>
          </div>
        ))}
      </div>

      <details className="verlauf">
        <summary>Verlauf ({p.versionen.length}){p.freigabe && ` · zuletzt freigegeben: ${p.freigabe}`}</summary>
        <ul>{p.versionen.map((v) => <li key={v.id}>{v.wann} · {v.wer}</li>)}</ul>
      </details>
      <p className="mut">
        Andere Sprachen:{' '}
        {p.andere.map((a, i) => <span key={a.sprache}>{i > 0 && ' · '}<Link href={`/redaktion/${p.nummer}/${a.sprache}`}>{a.sprache.toUpperCase()}</Link> ({STATUS[a.status]})</span>)}
      </p>
    </div>
  )
}
