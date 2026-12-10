import type { ReactNode } from 'react'

// ﷺ, ﷻ und verwandte Zeichen (U+FDF0–FDFF) fehlen in Literata und Hanken Grotesk: in Amiri setzen
const SEGEN = /([ﷰ-﷿])/

export function segen(text: string): ReactNode[] {
  return text.split(SEGEN).map((t, i) => (SEGEN.test(t) ? <span key={i} className="segen">{t}</span> : t))
}
