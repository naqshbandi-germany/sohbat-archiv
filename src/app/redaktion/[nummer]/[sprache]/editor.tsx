'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import type { FassungStatus } from '@prisma/client'
import { STATUS_NAME as STATUS } from '@/lib/rollen'
import { richtung } from '@/lib/i18n'
import { freigeben, kommentarErledigt, kommentarNeu, pdfNeu, speichern, vorlegen, zurueckgeben, zurueckziehen, type Ergebnis } from './aktionen'

type Kommentar = { id: string; zitat: string | null; absatz: number | null; text: string; autor: string; erledigt: boolean; datum: string }
type Props = {
  fassungId: string; nummer: string; sprache: string; sprachname: string; darf: boolean; chef: boolean
  status: FassungStatus; maschinell: boolean; stand: string; titel: string; absaetze: string[]
  quelle: { sprache: string; sprachname: string; titel: string; absaetze: string[] } | null
  kommentare: Kommentar[]; versionen: { id: string; wer: string; wann: string }[]
  freigabe: string | null; andere: { sprache: string; status: FassungStatus }[]
  pdf: { zustand: PdfZustand; id: string | null }; nurLesen: string | null
}
export type PdfZustand = 'aktuell' | 'veraltet' | 'hochgeladen' | 'keins'
const PDF_TEXT: Record<PdfZustand, string> = {
  aktuell: 'PDF aktuell', veraltet: 'PDF veraltet: Text nach dem PDF geändert', hochgeladen: 'PDF vom Hochladen', keins: 'Noch kein PDF',
}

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
  const [wordLaeuft, setWordLaeuft] = useState(false)
  const dateiFeld = useRef<HTMLInputElement>(null)
  const ohneWarnung = useRef(false)

  // Meldung nach einem Word-Upload (die Seite wird danach neu geladen)
  useEffect(() => {
    const m = sessionStorage.getItem('word-meldung')
    if (m) { sessionStorage.removeItem('word-meldung'); setMeldung({ art: 'ok', text: m }) }
  }, [])

  async function wordHochladen(datei: File, erzwingen = false) {
    if (ungespeichert && !erzwingen && !confirm('Im Editor gibt es ungespeicherte Änderungen. Sie gehen verloren, wenn du jetzt die Word-Datei übernimmst. Fortfahren?')) return
    setWordLaeuft(true)
    try {
      const fd = new FormData()
      fd.set('datei', datei)
      if (erzwingen) fd.set('erzwingen', '1')
      const res = await fetch(`/redaktion/${p.nummer}/${p.sprache}/word`, { method: 'POST', body: fd })
      const r = await res.json().catch(() => ({ fehler: 'Unerwartete Antwort vom Server.' }))
      if (r.konflikt) {
        if (confirm(`${r.fehler}\n\nTrotzdem übernehmen?`)) return wordHochladen(datei, true)
        setMeldung({ art: 'fehler', text: 'Word-Datei nicht übernommen. Bitte die aktuelle Fassung neu herunterladen.' })
      } else if (r.ok) {
        sessionStorage.setItem('word-meldung', r.meldung)
        ohneWarnung.current = true
        window.location.reload()
      } else setMeldung({ art: 'fehler', text: r.fehler ?? 'Hochladen fehlgeschlagen.' })
    } finally {
      setWordLaeuft(false)
      if (dateiFeld.current) dateiFeld.current.value = ''
    }
  }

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
  const [pdf, setPdf] = useState<PdfZustand>(p.pdf.zustand)
  const router = useRouter()
  const offen = p.kommentare.filter((k) => !k.erledigt).length

  // Warnung beim Verlassen mit ungespeicherten Änderungen
  useEffect(() => {
    const warnen = (e: BeforeUnloadEvent) => { if (ungespeichert && !ohneWarnung.current) e.preventDefault() }
    window.addEventListener('beforeunload', warnen)
    return () => window.removeEventListener('beforeunload', warnen)
  }, [ungespeichert])

  function auswerten(r: Ergebnis, ok: string) {
    if (r.ok) { setStand(r.stand); setMeldung({ art: 'ok', text: r.hinweis ? `${ok} ${r.hinweis}` : ok }) } else setMeldung({ art: 'fehler', text: r.fehler })
    return r.ok
  }

  function sichern(danach?: (stand: string) => Promise<void>) {
    starte(async () => {
      const r = await speichern(p.fassungId, stand, titel, text)
      if (!auswerten(r, 'Gespeichert.') || !r.ok) return
      setGespeichert({ titel, text })
      if (status === 'ENTWURF') setStatus('IN_PRUEFUNG')
      if (status === 'FREIGEGEBEN' && r.stand !== stand) setPdf((x) => (x === 'aktuell' ? 'veraltet' : x))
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

  function vorlage() {
    if (offen > 0 && !confirm(`Es gibt noch ${offen} offene Kommentare. Trotzdem zur Freigabe vorlegen?`)) return
    sichern(async (neuerStand) => {
      const r = await vorlegen(p.fassungId, neuerStand)
      if (auswerten(r, 'Zur Freigabe vorgelegt. Die Chefredaktion sieht die Fassung jetzt in ihrer Übersicht.')) setStatus('ZUR_FREIGABE')
    })
  }

  function freigabe() {
    if (offen > 0 && !confirm(`Es gibt noch ${offen} offene Kommentare. Trotzdem freigeben?`)) return
    sichern(async (neuerStand) => {
      const r = await freigeben(p.fassungId, neuerStand)
      if (auswerten(r, 'Freigegeben. Die Fassung ist jetzt auf der Website.')) { setStatus('FREIGEGEBEN'); if (r.ok && r.hinweis?.startsWith('PDF erzeugt')) setPdf('aktuell') }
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
        {p.darf && !p.chef && status !== 'FREIGEGEBEN' && status !== 'ZUR_FREIGABE' && <button className="btn" disabled={laeuft} onClick={vorlage}>Fertig: zur Freigabe vorlegen</button>}
        {p.darf && !p.chef && status === 'ZUR_FREIGABE' && <span className="mut">Liegt der Chefredaktion vor.</span>}
        {p.chef && status === 'ZUR_FREIGABE' && (
          <button className="btn g" disabled={laeuft} onClick={() => starte(async () => { if (auswerten(await zurueckgeben(p.fassungId), 'Zur weiteren Bearbeitung zurückgegeben. Am besten einen Kommentar dazu schreiben.')) setStatus('IN_PRUEFUNG') })}>Zurückgeben</button>
        )}
        {p.chef && status !== 'FREIGEGEBEN' && <button className="btn" disabled={laeuft} onClick={freigabe}>Freigeben</button>}
        {p.chef && status === 'FREIGEGEBEN' && (
          <button className="btn g" disabled={laeuft} onClick={() => starte(async () => { if (auswerten(await zurueckziehen(p.fassungId), 'Von der Website genommen.')) setStatus('IN_PRUEFUNG') })}>Zurückziehen</button>
        )}
        {status === 'FREIGEGEBEN' && <Link className="link" href={`/${p.sprache}/${p.nummer}`}>Auf der Website ansehen</Link>}
      </div>
      {status === 'FREIGEGEBEN' && (
        <div className="word-leiste pdf-leiste">
          <b>PDF</b>
          <span className={`pdf-st pdf-${pdf}`}>{PDF_TEXT[pdf]}</span>
          {p.pdf.id && <a className="link" href={`/datei/${p.pdf.id}`} target="_blank" rel="noreferrer">Ansehen</a>}
          {p.chef && (
            <button className={`btn${pdf === 'veraltet' || pdf === 'keins' ? '' : ' g'} klein`} disabled={laeuft || ungespeichert} title={ungespeichert ? 'Erst speichern' : undefined}
              onClick={() => starte(async () => { if (auswerten(await pdfNeu(p.fassungId, stand), '')) { setPdf('aktuell'); router.refresh() } })}>
              {laeuft ? 'Wird erzeugt …' : 'PDF neu erzeugen'}
            </button>
          )}
          {p.chef && <span className="mut">Korrekturen an der freigegebenen Fassung sind sofort auf der Website; das PDF danach neu erzeugen.</span>}
        </div>
      )}
      <div className="word-leiste">
        <b>Lieber in Word?</b>
        <a className="btn g klein" href={`/redaktion/${p.nummer}/${p.sprache}/word`} download>Als Word herunterladen</a>
        {p.darf && (
          <>
            <button className="btn g klein" disabled={wordLaeuft} onClick={() => dateiFeld.current?.click()}>{wordLaeuft ? 'Wird übernommen …' : 'Word-Datei hochladen'}</button>
            <input ref={dateiFeld} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden
              onChange={(e) => { const d = e.target.files?.[0]; if (d) wordHochladen(d) }} />
          </>
        )}
        <details className="word-hilfe">
          <summary>So geht es</summary>
          <p>
            Die Word-Datei enthält Titel, Text und alle offenen Kommentare. In Word darfst du frei korrigieren, auch mit
            „Änderungen nachverfolgen“ (beim Hochladen gelten alle Änderungen als angenommen). Kommentare kannst du
            beantworten, neu setzen, als erledigt markieren oder löschen. Erledigte und gelöschte Kommentare werden hier
            ebenfalls erledigt, neue erscheinen hier am selben Absatz. Format und Dateiname bitte als .docx lassen.
            Freigeben geht danach hier mit „Freigeben“.
          </p>
        </details>
      </div>
      {meldung && <p className={meldung.art === 'ok' ? 'okm' : 'fehler'} role="status">{meldung.text}</p>}
      {!p.darf && <p className="hinweis-box">Nur lesen: {p.nurLesen ?? 'Diese Sprache ist dir nicht zugeordnet.'}</p>}
      {p.absaetze.length && p.quelle && Math.abs(p.quelle.absaetze.length - p.absaetze.length) > 2 && (
        <p className="hinweis-box">Original und Übersetzung haben unterschiedlich viele Absätze ({p.quelle.absaetze.length} / {p.absaetze.length}); die Gegenüberstellung ist dann nur ungefähr.</p>
      )}

      <div className={`ed-gitter${quelleZeigen && p.quelle ? '' : ' ohne-quelle'}`}>
        {quelleZeigen && p.quelle && <div className="ed-kopf">Original ({p.quelle.sprachname})</div>}
        <div className="ed-kopf">{p.sprachname}</div>
        <div className="ed-kopf">Kommentare</div>

        {quelleZeigen && p.quelle && <div className="quelle titelzeile" lang={p.quelle.sprache} dir={richtung(p.quelle.sprache)}>{p.quelle.titel}</div>}
        <input className="titel-feld" value={titel} onChange={(e) => setTitel(e.target.value)} readOnly={!p.darf} aria-label="Titel" lang={p.sprache} dir={richtung(p.sprache)} />
        <div className="kom-spalte">{ohneAbsatz.map(kommentarKarte)}</div>

        {absaetze.map((a, i) => (
          <div className="zeile" key={i}>
            {quelleZeigen && p.quelle && <div className="quelle" lang={p.quelle.sprache} dir={richtung(p.quelle.sprache)}><span className="nr">{i + 1}</span>{p.quelle.absaetze[i] ?? ''}</div>}
            <div lang={p.sprache} dir={richtung(p.sprache)}>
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
