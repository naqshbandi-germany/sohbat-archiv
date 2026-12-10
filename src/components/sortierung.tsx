'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'

export function Sortierung({ wert, optionen, label }: { wert: string; optionen: [string, string][]; label: string }) {
  const router = useRouter()
  const pfad = usePathname()
  const such = useSearchParams()
  return (
    <select aria-label={label} value={wert} onChange={(e) => {
      const p = new URLSearchParams(such.toString())
      e.target.value === 'neu' ? p.delete('sort') : p.set('sort', e.target.value)
      router.replace(`${pfad}${p.size ? '?' + p : ''}`, { scroll: false })
    }}>
      {optionen.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>
  )
}
