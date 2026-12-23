import type { FassungStatus } from '@prisma/client'
import { SPRACHEN, TEXTE } from '@/lib/i18n'
import { STATUS_NAME } from '@/lib/rollen'

/** Sprachkürzel einer Sohbat: Original gerahmt, Freigegebenes dunkel, noch nicht Freigegebenes grau */
export function Sprachstand({ fassungen, original }: { fassungen: { sprache: string; status: FassungStatus }[]; original: string[] }) {
  return (
    <span className="spst">
      {SPRACHEN.map((l) => {
        const f = fassungen.find((x) => x.sprache === l)
        if (!f) return null
        const o = original.includes(l)
        const text = `${TEXTE.de.sprachname[l]}: ${o ? 'Original, ' : ''}${STATUS_NAME[f.status]}`
        return <span key={l} className={`${o ? 'orig' : ''}${f.status === 'FREIGEGEBEN' ? ' frei' : ''}`} title={text} aria-label={text} role="img">{l.toUpperCase()}</span>
      })}
    </span>
  )
}

export function SprachstandLegende() {
  return (
    <span className="spst spst-legende">
      <span className="orig frei" aria-hidden="true">DE</span> Original
      <span className="frei" aria-hidden="true">EN</span> freigegeben
      <span aria-hidden="true">FR</span> noch nicht freigegeben
    </span>
  )
}
