'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { memo, useCallback, useEffect, useMemo, useRef, useState, useTransition, type MouseEvent as ReactMouseEvent } from 'react'
import type { Editor as TiptapEditor } from '@tiptap/react'
import type { FassungStatus } from '@prisma/client'
import { STATUS_NAME as STATUS } from '@/lib/rollen'
import { richtung } from '@/lib/i18n'
import { glossarFuer } from '@/lib/glossar'
import { absatzZuDoc, istZitat, praefixVon } from '@/lib/absatz-doc'
import { anWortgrenzen, kursivStellen, kursivVorschlaege, zerlegen } from '@/lib/kursiv-abgleich'
import { freigeben, kommentarErledigt, kommentarNeu, korrekturBeginnen, korrekturVerwerfen, pdfNeu, speichern, vorlegen, zurueckgeben, zurueckziehen, zwischenspeichern, type Ergebnis } from './aktionen'
import { AbsatzEditor, auswahlImText, kursivSetzen, type AbsatzApi, type Fokus, type FormatZustand } from './absatz-editor'
import { festhalten, kannVor, kannZurueck, springen, verlaufStart, wann, type Stand, type Verlauf } from './sitzungsverlauf'

type Kommentar = { id: string; zitat: string | null; absatz: number | null; text: string; autor: string; erledigt: boolean; datum: string }
type Props = {
  fassungId: string; nummer: string; sprache: string; sprachname: string; darf: boolean; chef: boolean
  status: FassungStatus; maschinell: boolean; stand: string; titel: string; absaetze: string[]
  quelle: { sprache: string; sprachname: string; titel: string; absaetze: string[] } | null
  kommentare: Kommentar[]; versionen: { id: string; wer: string; wann: string }[]
  freigabe: string | null; andere: { sprache: string; status: FassungStatus }[]
  pdf: { zustand: PdfZustand; id: string | null }
  korrektur: FassungStatus | null; ausgabe: number
  /** automatisch gesicherter Zwischenstand, neuer als die gespeicherte Fassung */
  zwischenstand: { titel: string; absaetze: string[]; am: string; von: string | null; eigen: boolean } | null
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

// Sitzungsverlauf: Momentaufnahme 1,5 s nach der letzten Änderung; Zwischenstand auf dem Server 3 s danach
const FESTHALTEN_MS = 1500
const SICHERN_MS = 3000
/** Absatz des Originals mit Kursiv und Fett; `marke` hebt die Stelle des Durchgangs hervor */
const OriginalAbsatz = memo(function OriginalAbsatz({ text, marke }: { text: string; marke: number | null }) {
  const p = absatzZuDoc(text, null).content[0]
  let pos = 0
  return (
    <span data-praefix={p.attrs.praefix || undefined} className={marke === 0 && istZitat(p.attrs.praefix) ? 'kt-marke' : undefined}>
      {(p.content ?? []).map((k, i) => {
        const t = k.type === 'text' ? k.text : k.attrs.text
        const hier = pos === marke
        pos += t.length
        const art = k.marks?.[0]?.type
        return art === 'italic' ? <em key={i} className={hier ? 'kt-marke' : undefined}>{t}</em> : art === 'bold' ? <strong key={i}>{t}</strong> : t
      })}
    </span>
  )
})

/** Kursive Stelle des Originals mit etwas Text davor und danach */
function umfeld(text: string, b: { start: number; ende: number }) {
  const vor = text.slice(0, b.start), nach = text.slice(b.ende), mitte = text.slice(b.start, b.ende)
  return (
    <>
      {vor.length > 32 ? `… ${vor.slice(-32).replace(/^\S*\s/, '')}` : vor}
      <em>{mitte.length > 90 ? `${mitte.slice(0, 60)} … ${mitte.slice(-20)}` : mitte}</em>
      {nach.length > 32 ? `${nach.slice(0, 32).replace(/\s\S*$/, '')} …` : nach}
    </>
  )
}

/** Durchgang „Kursiv aus Original“: Reihenfolge der Stellen (Index in kursivStellen) und wo er steht */
type Durchgang = { folge: number[]; pos: number; gesetzt: number }

const ohneMaus = (e: ReactMouseEvent) => e.preventDefault()

export function Editor(p: Props) {
  // Start: wiederhergestellter Zwischenstand, sonst die gespeicherte Fassung (mindestens ein Absatz zum Schreiben)
  const start = p.zwischenstand ?? { titel: p.titel, absaetze: p.absaetze }
  const [titel, setTitel] = useState(start.titel)
  const [absaetze, setAbsaetze] = useState(start.absaetze.length ? start.absaetze : [''])
  // Refs spiegeln den neuesten Stand sofort (Tastenkürzel kommen schneller als das Neuzeichnen)
  const titelRef = useRef(titel)
  const absRef = useRef(absaetze)
  const setzeTitel = (t: string) => { titelRef.current = t; setTitel(t) }
  const setzeAbs = (a: string[]) => { absRef.current = a; setAbsaetze(a) }
  const [stand, setStand] = useState(p.stand)
  const [status, setStatus] = useState(p.status)
  const [korr, setKorr] = useState(p.korrektur)
  // freigegeben und keine Korrektur offen: Text gesperrt
  const gesperrt = status === 'FREIGEGEBEN' && !korr
  const bearbeitbar = p.darf && !gesperrt
  const arb = korr ?? status
  const [meldung, setMeldung] = useState<{ art: 'ok' | 'fehler'; text: string } | null>(null)
  const [laeuft, starte] = useTransition()
  // sichtbare Rückmeldung: welcher Knopf gerade arbeitet und welcher eben fertig wurde
  const [aktion, setAktion] = useState<string | null>(null)
  const [fertig, setFertig] = useState<string | null>(null)
  const aktionRef = useRef<string | null>(null)
  function los(key: string, fn: () => Promise<unknown>) {
    aktionRef.current = key
    setAktion(key)
    setFertig(null)
    starte(async () => {
      try { await fn() } finally { setAktion(null) }
    })
  }
  useEffect(() => {
    if (!fertig) return
    const t = setTimeout(() => setFertig(null), 2500)
    return () => clearTimeout(t)
  }, [fertig])
  // Bestätigungen verschwinden von selbst, Fehler bleiben bis zum Schließen
  useEffect(() => {
    if (meldung?.art !== 'ok') return
    const t = setTimeout(() => setMeldung(null), 6000)
    return () => clearTimeout(t)
  }, [meldung])
  const beschriftung = (key: string, normal: string, laufend: string, erledigt: string) =>
    aktion === key ? <><span className="spin" aria-hidden="true" />{laufend}</> : fertig === key ? <><span aria-hidden="true">✓</span>{erledigt}</> : normal
  const knopf = (key: string) => ({ 'aria-busy': aktion === key || undefined, 'data-fertig': fertig === key || undefined })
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

  const text = absaetze.filter((a) => a.trim()).join('\n\n')
  const [gespeichert, setGespeichert] = useState({ titel: p.titel, text: p.absaetze.join('\n\n') })
  const ungespeichert = titel !== gespeichert.titel || text !== gespeichert.text

  // ---------- Sitzungsverlauf (Rückgängig / Wiederherstellen) ----------
  const [verlauf, setVerlauf] = useState<Verlauf>(() => {
    const v = verlaufStart({ titel: p.titel, absaetze: p.absaetze }, Date.now(), p.zwischenstand ? 'Gespeicherte Fassung' : 'Sitzungsbeginn')
    return p.zwischenstand ? festhalten(v, start, Date.now(), 'Zwischenstand wiederhergestellt') : v
  })
  const verlaufRef = useRef(verlauf)
  const [verlaufOffen, setVerlaufOffen] = useState(false)
  const festhaltenJetzt = useCallback(() => {
    const v = festhalten(verlaufRef.current, { titel: titelRef.current, absaetze: absRef.current }, Date.now())
    if (v !== verlaufRef.current) { verlaufRef.current = v; setVerlauf(v) }
    return v
  }, [])
  useEffect(() => {
    const t = setTimeout(festhaltenJetzt, FESTHALTEN_MS)
    return () => clearTimeout(t)
  }, [titel, absaetze, festhaltenJetzt])
  const gehe = useCallback((pos: number) => {
    const v = springen(festhaltenJetzt(), pos)
    verlaufRef.current = v
    setVerlauf(v)
    const e: Stand = v.eintraege[v.pos]
    titelRef.current = e.titel; setTitel(e.titel)
    absRef.current = e.absaetze; setAbsaetze(e.absaetze)
  }, [festhaltenJetzt])
  const zurueck = useCallback(() => gehe(verlaufRef.current.pos - 1), [gehe])
  const vor = useCallback(() => gehe(verlaufRef.current.pos + 1), [gehe])
  // Uhr für „vor 5 s“ (erst nach dem Laden, sonst weicht das Server-HTML ab)
  const [jetzt, setJetzt] = useState(0)
  useEffect(() => {
    setJetzt(Date.now())
    const t = setInterval(() => setJetzt(Date.now()), 5000)
    return () => clearInterval(t)
  }, [])

  // ---------- Absatz-Editoren ----------
  const editoren = useRef(new Map<number, TiptapEditor>())
  const [fokus, setFokus] = useState<Fokus | null>(null)
  const fokusNr = useRef(0)
  const [fmt, setFmt] = useState<(FormatZustand & { i: number }) | null>(null)
  const [waehler, setWaehler] = useState<number | null>(null)
  const api = useMemo<AbsatzApi>(() => ({
    aendern(i, wert) {
      const a = absRef.current
      if (a[i] === wert) return
      const n = a.slice(); n[i] = wert
      setzeAbs(n)
    },
    teilen(i, vorher, nachher, dazwischen = []) {
      festhaltenJetzt()
      const n = absRef.current.slice()
      n.splice(i, 1, vorher, ...dazwischen, nachher)
      setzeAbs(n)
      festhaltenJetzt()
      setFokus({ i: i + 1 + dazwischen.length, pos: 'start', n: ++fokusNr.current })
    },
    verbinden(j) {
      const a = absRef.current
      if (j <= 0 || j >= a.length) return
      festhaltenJetzt()
      const ed = editoren.current.get(j - 1)
      const pos = ed ? ed.state.doc.content.size - 1 : 'ende'
      const n = a.slice()
      n.splice(j - 1, 2, a[j - 1] + a[j].slice(praefixVon(a[j]).length))
      setzeAbs(n)
      festhaltenJetzt()
      setFokus({ i: j - 1, pos, n: ++fokusNr.current })
    },
    wechseln(i, r) {
      const j = i + r
      if (j < 0 || j >= absRef.current.length) return
      setFokus({ i: j, pos: r < 0 ? 'ende' : 'start', n: ++fokusNr.current })
    },
    rueckgaengig: () => zurueck(),
    wiederherstellen: () => vor(),
    ersteNennung(id, i) {
      const g = glossarFuer(p.sprache)
      if (absRef.current.some((a, j) => j !== i && g.finde(a).some((t) => t.eintrag.id === id))) return false
      let da = false
      editoren.current.get(i)?.state.doc.descendants((n) => { if (n.type.name === 'begriff' && n.attrs.id === id) da = true })
      return !da
    },
    registrieren(i, ed) { if (ed) editoren.current.set(i, ed); else editoren.current.delete(i) },
    zustand(i, z) { setFmt((alt) => (alt && alt.i === i && alt.kursiv === z.kursiv && alt.zitat === z.zitat ? alt : { i, ...z })) },
    waehlerOeffnen: (i) => setWaehler(i),
    festhalten: () => { festhaltenJetzt() },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [p.sprache, festhaltenJetzt, zurueck, vor])
  const aktiverEditor = () => (fmt ? editoren.current.get(fmt.i) : undefined)
  function zitatUmschalten() {
    const ed = aktiverEditor()
    if (!ed) return
    const praefix = String(ed.state.doc.firstChild?.attrs.praefix ?? '')
    ed.chain().focus().updateAttributes('paragraph', { praefix: istZitat(praefix) ? '' : '> ' }).run()
  }

  // ---------- Kursiv aus dem Original übertragen ----------
  const quelleAbs = p.quelle?.absaetze
  const hatKursiv = useMemo(() => !!quelleAbs && kursivStellen(quelleAbs).length > 0, [quelleAbs])
  const [gang, setGang] = useState<Durchgang | null>(null)
  const [auswahl, setAuswahl] = useState<{ absatz: number; start: number; ende: number } | null>(null)
  const gangAktiv = !!gang && bearbeitbar
  const vorschlaege = useMemo(() => (gangAktiv && quelleAbs ? kursivVorschlaege(quelleAbs, absaetze, p.sprache) : null), [gangAktiv, quelleAbs, absaetze, p.sprache])
  const schritt = gang && vorschlaege ? vorschlaege[gang.folge[gang.pos]] : null
  const ktAbsatz = schritt ? auswahl?.absatz ?? schritt.vorschlag.absatz : null
  const ktMarke = schritt ? auswahl ?? schritt.vorschlag.bereich : null
  const ktKnopf = useRef<HTMLButtonElement>(null)
  const perMaus = useRef(false)
  function kursivStarten() {
    if (!quelleAbs) return
    const folge = kursivVorschlaege(quelleAbs, absRef.current, p.sprache).flatMap((v, i) => (v.vorschlag.schon ? [] : [i]))
    if (!folge.length) return setMeldung({ art: 'ok', text: 'Alles, was im Original kursiv oder Zitat ist, ist es hier schon.' })
    festhaltenJetzt()
    setQuelleZeigen(true)
    setWaehler(null)
    setAuswahl(null)
    setGang({ folge, pos: 0, gesetzt: 0 })
  }
  function kursivWeiter(gesetzt: boolean) {
    if (!gang) return
    if (auswahl) { const ed = editoren.current.get(auswahl.absatz); ed?.commands.setTextSelection(ed.state.selection.to) }
    setAuswahl(null)
    const n = gang.gesetzt + (gesetzt ? 1 : 0)
    if (gang.pos + 1 < gang.folge.length) return setGang({ ...gang, pos: gang.pos + 1, gesetzt: n })
    setGang(null)
    const rest = gang.folge.length - n
    setMeldung({ art: 'ok', text: `Durchgang beendet: ${n} übernommen${rest ? `, ${rest} übersprungen` : ''}.` })
  }
  function kursivUebernehmen() {
    const ed = ktAbsatz == null ? undefined : editoren.current.get(ktAbsatz)
    if (!ed || !ktMarke) return
    if (schritt?.stelle.zitat) ed.commands.updateAttributes('paragraph', { praefix: '> ' })
    else if (!kursivSetzen(ed, ktMarke.start, ktMarke.ende)) return
    festhaltenJetzt()
    kursivWeiter(true)
  }
  // Selbst markierter Text ersetzt den Vorschlag (erst beim Loslassen, sonst wandert das Fenster unter die Maus)
  useEffect(() => {
    if (!gangAktiv) return
    const lesen = (e: Event) => setTimeout(() => {
      for (const [i, ed] of editoren.current) {
        if (!ed.isFocused) continue
        const a = auswahlImText(ed)
        const b = a && anWortgrenzen(a.text, a)
        setAuswahl(b ? { absatz: i, ...b } : null)
        perMaus.current = e.type === 'mouseup'
      }
    }, 0)
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setGang(null); setAuswahl(null) } }
    document.addEventListener('keydown', esc)
    document.addEventListener('mouseup', lesen)
    document.addEventListener('keyup', lesen)
    return () => { document.removeEventListener('keydown', esc); document.removeEventListener('mouseup', lesen); document.removeEventListener('keyup', lesen) }
  }, [gangAktiv])
  // nach dem Markieren mit der Maus genügt Enter (mit der Tastatur bleibt der Cursor im Text)
  useEffect(() => {
    if (!auswahl || !perMaus.current) return
    ktKnopf.current?.focus({ preventScroll: true })
    document.querySelector('.kt-fenster')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [auswahl])
  // Zur nächsten Stelle blättern; der Knopf bekommt den Fokus, damit Enter genügt
  const gangPos = gang?.pos
  useEffect(() => {
    if (!gangAktiv) return
    const t = setTimeout(() => {
      const f = document.querySelector('.kt-fenster')
      const ziel = f?.closest('.abs-feld')?.querySelector('.kt-marke') ?? f
      const r = ziel?.getBoundingClientRect()
      if (r && (r.top < 140 || r.bottom > window.innerHeight - 190)) window.scrollBy({ top: r.top - window.innerHeight * 0.4, behavior: 'smooth' })
      ktKnopf.current?.focus({ preventScroll: true })
    }, 60)
    return () => clearTimeout(t)
  }, [gangAktiv, gangPos])
  const ktFenster = gang && schritt && (
    <div role="dialog" aria-label="Kursiv aus Original übertragen" lang="de" dir="ltr">
      <p className="kt-kopf">
        <span>{gang.pos + 1} von {gang.folge.length}</span>
        <button type="button" className="toast-zu" aria-label="Durchgang beenden" title="Beenden (Esc)" onMouseDown={ohneMaus} onClick={() => { setGang(null); setAuswahl(null) }}>×</button>
      </p>
      <p className="kt-original" lang={p.quelle!.sprache} dir={richtung(p.quelle!.sprache)}>{umfeld(zerlegen(quelleAbs![schritt.stelle.absatz]).text, schritt.stelle)}</p>
      {!ktMarke && <p className="mut">Nicht gefunden. Du kannst die Stelle in der Übersetzung selbst markieren.</p>}
      {ktMarke && !auswahl && schritt.vorschlag.art === 'vermutet' && <p className="mut">Vermutete Stelle. Passt sie nicht, markiere die richtige.</p>}
      <div className="acts">
        {ktMarke && <button ref={ktKnopf} type="button" className="btn klein" onMouseDown={ohneMaus} onClick={kursivUebernehmen}>{schritt.stelle.zitat ? 'Als Zitat setzen' : 'Kursiv setzen'}</button>}
        <button ref={ktMarke ? undefined : ktKnopf} type="button" className="btn g klein" onMouseDown={ohneMaus} onClick={() => kursivWeiter(false)}>Überspringen</button>
      </div>
    </div>
  )

  // ---------- Zwischenstand automatisch auf dem Server sichern ----------
  const [gesichert, setGesichert] = useState({ titel: start.titel, text: start.absaetze.join('\n\n') })
  const gesichertRef = useRef(gesichert)
  const [sicherung, setSicherung] = useState<{ laeuft: boolean; am: number | null; fehler: string | null }>({ laeuft: false, am: p.zwischenstand ? Date.parse(p.zwischenstand.am) : null, fehler: null })
  const sicherungLaeuft = useRef<Promise<void> | null>(null)
  const sicherungsTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const standRef = useRef(p.stand)
  const nichtGesichert = titel !== gesichert.titel || text !== gesichert.text
  const zwischenSichern = useCallback(async () => {
    if (sicherungsTimer.current) { clearTimeout(sicherungsTimer.current); sicherungsTimer.current = null }
    if (sicherungLaeuft.current) await sicherungLaeuft.current
    const t = titelRef.current, x = absRef.current.filter((a) => a.trim()).join('\n\n')
    if (t === gesichertRef.current.titel && x === gesichertRef.current.text) return
    const stand0 = standRef.current
    setSicherung((s) => ({ ...s, laeuft: true }))
    sicherungLaeuft.current = (async () => {
      try {
        const r = await zwischenspeichern(p.fassungId, stand0, t, x)
        if (r.ok) {
          gesichertRef.current = { titel: t, text: x }
          setGesichert(gesichertRef.current)
          setSicherung({ laeuft: false, am: Date.now(), fehler: null })
        } else if (standRef.current === stand0) {
          setSicherung((s) => (s.fehler === r.fehler ? { ...s, laeuft: false } : { laeuft: false, am: s.am, fehler: r.fehler }))
          setMeldung((m) => (m?.text === r.fehler ? m : { art: 'fehler', text: r.fehler }))
        } else setSicherung((s) => ({ ...s, laeuft: false }))
      } catch {
        setSicherung((s) => ({ ...s, laeuft: false, fehler: 'Keine Verbindung zum Server.' }))
      } finally {
        sicherungLaeuft.current = null
      }
    })()
    await sicherungLaeuft.current
  }, [p.fassungId])
  useEffect(() => {
    if (!bearbeitbar || !nichtGesichert) return
    sicherungsTimer.current = setTimeout(zwischenSichern, SICHERN_MS)
    return () => { if (sicherungsTimer.current) clearTimeout(sicherungsTimer.current) }
  }, [titel, text, bearbeitbar, nichtGesichert, zwischenSichern])
  // beim Verlassen des Tabs sofort sichern
  useEffect(() => {
    const weg = () => { if (document.visibilityState === 'hidden' && bearbeitbar) void zwischenSichern() }
    document.addEventListener('visibilitychange', weg)
    return () => document.removeEventListener('visibilitychange', weg)
  }, [bearbeitbar, zwischenSichern])
  // Hinweis auf den wiederhergestellten Zwischenstand (Uhrzeit erst im Browser, wegen der Zeitzone)
  const [zwHinweis, setZwHinweis] = useState<string | null>(null)
  useEffect(() => {
    const z = p.zwischenstand
    if (!z) return
    const d = new Date(z.am)
    const heute = d.toDateString() === new Date().toDateString()
    const zeit = heute ? d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })
    setZwHinweis(`Zwischenstand von ${zeit}${z.von && !z.eigen ? ` (${z.von})` : ''} wiederhergestellt.`)
  }, [p.zwischenstand])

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
    const warnen = (e: BeforeUnloadEvent) => { if (ungespeichert && nichtGesichert && !ohneWarnung.current) e.preventDefault() }
    window.addEventListener('beforeunload', warnen)
    return () => window.removeEventListener('beforeunload', warnen)
  }, [ungespeichert, nichtGesichert])

  function auswerten(r: Ergebnis, ok: string) {
    if (r.ok) { setStand(r.stand); standRef.current = r.stand; setFertig(aktionRef.current); if (ok || r.hinweis) setMeldung({ art: 'ok', text: r.hinweis ? `${ok} ${r.hinweis}`.trim() : ok }) } else setMeldung({ art: 'fehler', text: r.fehler })
    return r.ok
  }

  function sichern(danach?: (stand: string) => Promise<void>, key = 'speichern') {
    los(key, async () => {
      // laufende automatische Sicherung abwarten, sonst meldet sie danach eine „fremde“ Änderung
      if (sicherungsTimer.current) { clearTimeout(sicherungsTimer.current); sicherungsTimer.current = null }
      if (sicherungLaeuft.current) await sicherungLaeuft.current
      const r = await speichern(p.fassungId, standRef.current, titel, text)
      if (!auswerten(r, 'Gespeichert.') || !r.ok) return
      setGespeichert({ titel, text })
      gesichertRef.current = { titel, text }
      setGesichert(gesichertRef.current)
      setSicherung({ laeuft: false, am: Date.now(), fehler: null })
      setZwHinweis(null)
      if (status === 'ENTWURF') setStatus('IN_PRUEFUNG')
      if (status === 'FREIGEGEBEN' && r.stand !== stand) setPdf((x) => (x === 'aktuell' ? 'veraltet' : x))
      if (danach) await danach(r.stand)
    })
  }

  // Strg+S speichert
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (bearbeitbar) sichern() }
    }
    window.addEventListener('keydown', taste)
    return () => window.removeEventListener('keydown', taste)
  })

  function vorlage() {
    if (offen > 0 && !confirm(`Es gibt noch ${offen} offene Kommentare. Trotzdem zur Freigabe vorlegen?`)) return
    sichern(async (neuerStand) => {
      aktionRef.current = 'vorlegen'
      const r = await vorlegen(p.fassungId, neuerStand)
      if (auswerten(r, 'Zur Freigabe vorgelegt. Die Chefredaktion sieht die Fassung jetzt in ihrer Übersicht.')) { if (korr) setKorr('ZUR_FREIGABE'); else setStatus('ZUR_FREIGABE') }
    }, 'vorlegen')
  }

  function freigabe() {
    if (offen > 0 && !confirm(`Es gibt noch ${offen} offene Kommentare. Trotzdem freigeben?`)) return
    sichern(async (neuerStand) => {
      aktionRef.current = 'freigeben'
      const r = await freigeben(p.fassungId, neuerStand)
      if (korr) {
        if (r.ok) { sessionStorage.setItem('word-meldung', `Korrektur freigegeben: Ausgabe ${p.ausgabe + 1} ist jetzt auf der Website. ${r.hinweis ?? ''}`); neuLadenOhneWarnung() } else auswerten(r, '')
        return
      }
      if (auswerten(r, 'Freigegeben. Die Fassung ist jetzt auf der Website.')) { setStatus('FREIGEGEBEN'); if (r.ok && r.hinweis?.startsWith('PDF erzeugt')) setPdf('aktuell') }
    }, 'freigeben')
  }

  function neuLadenOhneWarnung() {
    ohneWarnung.current = true
    window.location.reload()
  }

  function korrekturStarten() {
    los('korrektur', async () => {
      const r = await korrekturBeginnen(p.fassungId)
      if (r.ok) { sessionStorage.setItem('word-meldung', 'Korrektur begonnen. Die Website zeigt bis zur Freigabe weiter die bisherige Ausgabe.'); neuLadenOhneWarnung() } else auswerten(r, '')
    })
  }

  function korrekturWeg() {
    if (!confirm('Korrektur verwerfen? Es gilt dann wieder die freigegebene Fassung. Die Zwischenstände bleiben im Verlauf.')) return
    los('verwerfen', async () => {
      const r = await korrekturVerwerfen(p.fassungId)
      if (r.ok) { sessionStorage.setItem('word-meldung', 'Korrektur verworfen.'); neuLadenOhneWarnung() } else auswerten(r, '')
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
      <div className={`ed-leiste${aktion ? ' beschaeftigt' : ''}`}>
        {bearbeitbar && (
          <div className="fmt" role="toolbar" aria-label="Bearbeiten">
            <button type="button" className="fmt-b" title="Rückgängig (Strg+Z)" aria-label="Rückgängig" disabled={!kannZurueck(verlauf)} onMouseDown={ohneMaus} onClick={zurueck}>↶</button>
            <span className="fmt-verlauf">
              <button type="button" className="fmt-b fmt-pfeil" title="Verlauf dieser Sitzung" aria-label="Verlauf dieser Sitzung" aria-expanded={verlaufOffen}
                disabled={verlauf.eintraege.length < 2} onMouseDown={ohneMaus} onClick={() => { festhaltenJetzt(); setJetzt(Date.now()); setVerlaufOffen(!verlaufOffen) }}>▾</button>
              {verlaufOffen && (
                <ul className="vl-liste" onMouseLeave={() => setVerlaufOffen(false)}>
                  {verlauf.eintraege.map((e, i) => (
                    <li key={i}>
                      <button type="button" aria-current={i === verlauf.pos || undefined} className={i > verlauf.pos ? 'spaeter' : undefined}
                        onMouseDown={ohneMaus} onClick={() => { gehe(i); setVerlaufOffen(false) }}>
                        {i === 0 ? e.was : `${wann(e.zeit, jetzt || Date.now())} · ${e.was}`}
                      </button>
                    </li>
                  )).reverse()}
                </ul>
              )}
            </span>
            <button type="button" className="fmt-b" title="Wiederherstellen (Strg+Y)" aria-label="Wiederherstellen" disabled={!kannVor(verlauf)} onMouseDown={ohneMaus} onClick={vor}>↷</button>
            <span className="fmt-trenner" aria-hidden="true" />
            <button type="button" className="fmt-b" title="Kursiv (Strg+I)" aria-label="Kursiv" aria-pressed={!!fmt?.kursiv} disabled={!fmt} onMouseDown={ohneMaus}
              onClick={() => aktiverEditor()?.chain().focus().toggleItalic().run()}><i>I</i></button>
            {hatKursiv && (
              <button type="button" className="fmt-b fmt-begriff" title="Führt durch alle Stellen, die im Original kursiv sind, und setzt sie auf Bestätigung auch hier kursiv" aria-pressed={!!gang}
                onMouseDown={ohneMaus} onClick={() => { if (gang) { setGang(null); setAuswahl(null) } else kursivStarten() }}>Kursiv aus Original</button>
            )}
            <button type="button" className="fmt-b" title="Zitatblock ein/aus" aria-label="Zitat" aria-pressed={!!fmt?.zitat} disabled={!fmt} onMouseDown={ohneMaus} onClick={zitatUmschalten}>❝</button>
            <button type="button" className="fmt-b fmt-begriff" title="Fachbegriff aus dem Glossar einfügen" onMouseDown={ohneMaus}
              onClick={() => setWaehler(waehler === null ? fmt?.i ?? 0 : null)}>+ Begriff</button>
          </div>
        )}
        <span className={`st st-${arb}`}>{korr ? `Korrektur · ${STATUS[korr]}` : STATUS[status]}</span>
        {p.ausgabe > 0 && <span className="pill" title="Interne Zählung: jede Freigabe ist eine Ausgabe">Ausgabe {p.ausgabe}{korr ? ` → ${p.ausgabe + 1}` : ''}</span>}
        {p.maschinell && <span className="pill">Übersetzung von Claude</span>}
        <span className="mut">{p.sprachname}</span>
        {bearbeitbar && (sicherung.fehler
          ? <span className="ungesp" title={sicherung.fehler}>Nicht gespeichert</span>
          : nichtGesichert || sicherung.laeuft
            ? <span className="sich">Speichert …</span>
            : sicherung.am && jetzt
              ? <span className="sich" title={ungespeichert ? 'Automatisch als Zwischenstand gesichert. „Speichern“ legt eine Version im Verlauf an.' : 'Als Version gespeichert.'}>Gespeichert · {wann(sicherung.am, jetzt)}</span>
              : null)}
        <span className="mut">Offene Kommentare: {offen}</span>
        <span className="platz" />
        {p.quelle && <button className="btn g" onClick={() => setQuelleZeigen(!quelleZeigen)}>{quelleZeigen ? 'Original ausblenden' : 'Original zeigen'}</button>}
        {p.kommentare.some((k) => k.erledigt) && (
          <button className="btn g" onClick={() => setErledigteZeigen(!erledigteZeigen)}>{erledigteZeigen ? 'Erledigte Kommentare ausblenden' : 'Erledigte Kommentare zeigen'}</button>
        )}
        {p.darf && <button className="btn g" disabled={laeuft || !ungespeichert || gesperrt} title={gesperrt ? 'Freigegeben: zum Ändern zuerst „Korrektur beginnen“' : undefined} {...knopf('speichern')} onClick={() => sichern()}>{beschriftung('speichern', 'Speichern', 'Wird gespeichert …', 'Gespeichert')}</button>}
        {bearbeitbar && !p.chef && arb !== 'ZUR_FREIGABE' && <button className="btn" disabled={laeuft} {...knopf('vorlegen')} onClick={vorlage}>{beschriftung('vorlegen', korr ? 'Korrektur zur Freigabe vorlegen' : 'Fertig: zur Freigabe vorlegen', 'Wird vorgelegt …', 'Vorgelegt')}</button>}
        {p.darf && !p.chef && arb === 'ZUR_FREIGABE' && <span className="mut">Liegt der Chefredaktion vor.</span>}
        {p.chef && arb === 'ZUR_FREIGABE' && (
          <button className="btn g" disabled={laeuft} {...knopf('zurueckgeben')} onClick={() => los('zurueckgeben', async () => { if (auswerten(await zurueckgeben(p.fassungId), 'Zur weiteren Bearbeitung zurückgegeben. Am besten einen Kommentar dazu schreiben.')) { if (korr) setKorr('IN_PRUEFUNG'); else setStatus('IN_PRUEFUNG') } })}>{beschriftung('zurueckgeben', 'Zurückgeben', 'Wird zurückgegeben …', 'Zurückgegeben')}</button>
        )}
        {p.chef && !gesperrt && <button className="btn" disabled={laeuft} {...knopf('freigeben')} onClick={freigabe}>{beschriftung('freigeben', korr ? 'Korrektur freigeben' : 'Freigeben', 'Wird freigegeben …', 'Freigegeben')}</button>}
        {p.chef && korr && <button className="btn g" disabled={laeuft} {...knopf('verwerfen')} onClick={korrekturWeg}>{beschriftung('verwerfen', 'Korrektur verwerfen', 'Wird verworfen …', 'Verworfen')}</button>}
        {p.chef && gesperrt && <button className="btn" disabled={laeuft} {...knopf('korrektur')} onClick={korrekturStarten}>{beschriftung('korrektur', 'Korrektur beginnen', 'Wird geöffnet …', 'Geöffnet')}</button>}
        {p.chef && gesperrt && (
          <button className="btn g" disabled={laeuft} {...knopf('zurueckziehen')} onClick={() => { if (confirm('Die Fassung von der Website nehmen?')) los('zurueckziehen', async () => { if (auswerten(await zurueckziehen(p.fassungId), 'Von der Website genommen.')) setStatus('IN_PRUEFUNG') }) }}>{beschriftung('zurueckziehen', 'Zurückziehen', 'Wird zurückgezogen …', 'Zurückgezogen')}</button>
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
              {...knopf('pdf')} onClick={() => los('pdf', async () => { if (auswerten(await pdfNeu(p.fassungId, stand), '')) { setPdf('aktuell'); router.refresh() } })}>
              {beschriftung('pdf', 'PDF neu erzeugen', 'PDF wird erzeugt …', 'PDF erzeugt')}
            </button>
          )}
          <span className="mut">Beim Freigeben, auch einer Korrektur, entsteht das PDF automatisch.</span>
        </div>
      )}
      <div className="word-leiste">
        <b>Lieber in Word?</b>
        <a className="btn g klein" href={`/redaktion/${p.nummer}/${p.sprache}/word`} download>Als Word herunterladen</a>
        {bearbeitbar && (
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
            Freigeben bzw. vorlegen geht danach hier im Editor.
          </p>
        </details>
      </div>
      <div className="toast-ort" aria-live="polite">
        {meldung && (
          <div className={`toast ${meldung.art === 'ok' ? 'okm' : 'fehler'}`} role={meldung.art === 'ok' ? 'status' : 'alert'}>
            <span aria-hidden="true">{meldung.art === 'ok' ? '✓' : '!'}</span>
            <span>{meldung.text}</span>
            <button className="toast-zu" onClick={() => setMeldung(null)} aria-label="Meldung schließen">×</button>
          </div>
        )}
      </div>
      {zwHinweis && bearbeitbar && (
        <p className="zw-hinweis">
          {zwHinweis}{' '}
          {verlauf.eintraege[0].was === 'Gespeicherte Fassung' && <button className="link" onClick={() => { gehe(0); setZwHinweis(null) }}>Gespeicherte Fassung laden</button>}{' '}
          <button className="link" onClick={() => setZwHinweis(null)}>Ausblenden</button>
        </p>
      )}
      {!p.darf && <p className="hinweis-box">Nur lesen: Diese Sprache ist dir nicht zugeordnet.</p>}
      {p.darf && gesperrt && (
        <p className="hinweis-box">
          {p.chef
            ? 'Freigegeben und gesperrt. Zum Ändern „Korrektur beginnen“: Die Website zeigt bis zur erneuten Freigabe weiter diese Fassung.'
            : 'Freigegeben und gesperrt. Eine Korrektur beginnt die Chefredaktion; danach kannst du hier mitarbeiten. Fehler gern als Kommentar melden.'}
        </p>
      )}
      {korr && <p className="hinweis-box">Korrektur von Ausgabe {p.ausgabe}: Hier bearbeitest du eine Arbeitskopie. Die Website zeigt weiter die freigegebene Fassung, bis die Korrektur freigegeben ist.</p>}
      {p.absaetze.length && p.quelle && Math.abs(p.quelle.absaetze.length - p.absaetze.length) > 2 && (
        <p className="hinweis-box">Original und Übersetzung haben unterschiedlich viele Absätze ({p.quelle.absaetze.length} / {p.absaetze.length}); die Gegenüberstellung ist dann nur ungefähr.</p>
      )}

      <div className={`ed-gitter${quelleZeigen && p.quelle ? '' : ' ohne-quelle'}`}>
        {quelleZeigen && p.quelle && <div className="ed-kopf">Original ({p.quelle.sprachname})</div>}
        <div className="ed-kopf">{p.sprachname}</div>
        <div className="ed-kopf">Kommentare</div>

        {quelleZeigen && p.quelle && <div className="quelle titelzeile" lang={p.quelle.sprache} dir={richtung(p.quelle.sprache)}>{p.quelle.titel}</div>}
        <input className="titel-feld" value={titel} onChange={(e) => setzeTitel(e.target.value)} onBlur={festhaltenJetzt} readOnly={!bearbeitbar} aria-label="Titel" lang={p.sprache} dir={richtung(p.sprache)} />
        <div className="kom-spalte">{ohneAbsatz.map(kommentarKarte)}</div>

        {absaetze.map((a, i) => (
          <div className="zeile" key={i}>
            {quelleZeigen && p.quelle && <div className="quelle" lang={p.quelle.sprache} dir={richtung(p.quelle.sprache)}><span className="nr">{i + 1}</span><OriginalAbsatz text={p.quelle.absaetze[i] ?? ''} marke={schritt?.stelle.absatz === i ? schritt.stelle.start : null} /></div>}
            <div lang={p.sprache} dir={richtung(p.sprache)}>
              <AbsatzEditor index={i} wert={a} sprache={p.sprache} bearbeitbar={bearbeitbar} fokus={fokus?.i === i ? fokus : null} waehler={waehler === i} api={api}
                durchgang={gangAktiv} marke={ktAbsatz === i ? ktMarke : null} fenster={ktAbsatz === i ? ktFenster : null} />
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
