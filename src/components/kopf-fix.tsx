'use client'

import { useEffect } from 'react'

/*
 * Fester Kopf: Die Leiste oben bleibt stehen; auf der Archivseite gleitet der große Titel darunter weg,
 * das Suchfeld bleibt sichtbar und wird beim Scrollen kompakter (Klasse „kompakt“ an <html>).
 * Setzt --kopf (Höhe der Leiste), --titel (wie weit das Suchband nach oben weggleitet) und
 * --oben (Unterkante des festen Kopfs, für die mitlaufenden Filter).
 */
export function KopfFix() {
  useEffect(() => {
    const html = document.documentElement
    let kompakt = false
    let rahmen = 0

    function messen() {
      const kopf = document.querySelector<HTMLElement>('header.kopf')
      const titel = document.querySelector<HTMLElement>('[data-hero-titel]')
      const band = document.querySelector<HTMLElement>('[data-suchband]')
      const k = kopf?.offsetHeight ?? 0
      html.style.setProperty('--kopf', `${k}px`)
      // Titel plus Abstand bis zum Suchfeld verschwindet unter der Leiste
      // (Bildschirm-Koordinaten: offsetTop zählt ab dem klebenden Band und taugt hier nicht)
      const weg = titel && band ? Math.round(titel.getBoundingClientRect().bottom - band.getBoundingClientRect().top) + 16 : 0
      html.style.setProperty('--titel', `${weg}px`)
      html.style.setProperty('--oben', `${band ? k + band.offsetHeight - weg : k}px`)
    }

    function scrollen() {
      cancelAnimationFrame(rahmen)
      rahmen = requestAnimationFrame(() => {
        // Schwelle mit Abstand, damit es an der Grenze nicht hin- und herspringt
        const y = window.scrollY
        const neu = kompakt ? y > 40 : y > 140
        if (neu !== kompakt) {
          kompakt = neu
          html.classList.toggle('kompakt', kompakt)
          messen()
        }
      })
    }

    messen()
    scrollen()
    const ro = new ResizeObserver(messen)
    document.querySelectorAll('header.kopf, [data-suchband]').forEach((e) => ro.observe(e))
    window.addEventListener('scroll', scrollen, { passive: true })
    window.addEventListener('resize', messen)
    return () => {
      ro.disconnect()
      window.removeEventListener('scroll', scrollen)
      window.removeEventListener('resize', messen)
      html.classList.remove('kompakt')
    }
  }, [])
  return null
}
