'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'

/** Sofortsuche: schreibt Begriff und Suchbereich in die Adresse, die Seite rechnet auf dem Server. */
export function Suchfeld({ platzhalter, volltext, nurTitel }: { platzhalter: string; volltext: string; nurTitel: string }) {
  const router = useRouter()
  const pfad = usePathname()
  const such = useSearchParams()
  const [q, setQ] = useState(such.get('q') ?? '')
  const [laedt, starte] = useTransition()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  // Zurück-Knopf oder „Alle zurücksetzen“: Feld mit der Adresse abgleichen
  useEffect(() => { setQ(such.get('q') ?? '') }, [such])

  function setze(werte: Record<string, string>) {
    const p = new URLSearchParams(such.toString())
    for (const [k, v] of Object.entries(werte)) v ? p.set(k, v) : p.delete(k)
    if ('q' in werte) {
      if (werte.q && !such.get('q') && !p.get('sort')) p.set('sort', 'relevanz')
      if (!werte.q && p.get('sort') === 'relevanz') p.delete('sort')
    }
    starte(() => router.replace(`${pfad}${p.size ? '?' + p : ''}`, { scroll: false }))
  }

  return (
    <div className="sf" role="search" aria-busy={laedt}>
      <input type="search" value={q} placeholder={platzhalter} aria-label={platzhalter} autoComplete="off"
        onChange={(e) => {
          const v = e.target.value
          setQ(v)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setze({ q: v.trim() }), 220)
        }} />
      <select aria-label={volltext} value={such.get('bereich') ?? ''} onChange={(e) => setze({ bereich: e.target.value })}>
        <option value="">{volltext}</option>
        <option value="titel">{nurTitel}</option>
      </select>
    </div>
  )
}
