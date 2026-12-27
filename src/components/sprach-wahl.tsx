'use client'

import Link from '@/components/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { EIGENNAME, SPRACHEN, type Sprache } from '@/lib/i18n'

/** Wechselt die Sprache und bleibt auf derselben Seite (gleiche Sohbat, gleiche Suche). */
export function SprachWahl({ aktuell }: { aktuell: Sprache }) {
  const pfad = usePathname()
  const such = useSearchParams()
  const rest = pfad.split('/').slice(2).join('/')
  const q = such.toString()
  return (
    <nav className="ls" aria-label="Sprache / Language">
      {SPRACHEN.map((l) => (
        <Link key={l} href={`/${l}${rest ? '/' + rest : ''}${q ? '?' + q : ''}`} hrefLang={l} lang={l}
          aria-current={l === aktuell ? 'true' : undefined} title={EIGENNAME[l]}>
          {l.toUpperCase()}
        </Link>
      ))}
    </nav>
  )
}
