'use client'

import { useEffect } from 'react'

type E = { art: 'SEITE' | 'FEHLT' | 'PDF' | 'BROWSER'; sohbat?: string; sprache: string }

function senden(e: E[]) {
  const daten = JSON.stringify({ e })
  if (!navigator.sendBeacon?.('/api/zaehlen', new Blob([daten], { type: 'application/json' }))) {
    fetch('/api/zaehlen', { method: 'POST', body: daten, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {})
  }
}

/** Einmal je Sitzung merken (sessionStorage, kein Cookie), damit Neuladen nicht doppelt zählt. */
function erstesMal(schluessel: string) {
  try {
    if (sessionStorage.getItem(schluessel)) return false
    sessionStorage.setItem(schluessel, '1')
  } catch { /* privates Fenster ohne Speicher: trotzdem zählen */ }
  return true
}

/**
 * Anonyme Zählung: Aufruf einer Sohbat in einer Sprache, ob die Sprache fehlte, PDF-Downloads
 * (Links mit data-pdf) und die Browsersprache einmal je Sitzung.
 */
export function Zaehler({ nummer, lang, gezeigt }: { nummer?: string; lang: string; gezeigt?: string }) {
  useEffect(() => {
    const e: E[] = []
    if (erstesMal('z:b')) {
      const b = (navigator.language || '').slice(0, 2).toLowerCase()
      if (/^[a-z]{2}$/.test(b)) e.push({ art: 'BROWSER', sprache: b })
    }
    if (nummer && erstesMal(`z:${nummer}:${lang}`)) {
      e.push({ art: 'SEITE', sohbat: nummer, sprache: lang })
      if (gezeigt && gezeigt !== lang) e.push({ art: 'FEHLT', sohbat: nummer, sprache: lang })
    }
    if (e.length) senden(e)
    if (!nummer) return
    const klick = (ev: MouseEvent) => {
      const a = (ev.target as Element | null)?.closest?.('a[data-pdf]')
      if (a) senden([{ art: 'PDF', sohbat: nummer, sprache: a.getAttribute('data-pdf') ?? '' }])
    }
    document.addEventListener('click', klick)
    return () => document.removeEventListener('click', klick)
  }, [nummer, lang, gezeigt])
  return null
}
