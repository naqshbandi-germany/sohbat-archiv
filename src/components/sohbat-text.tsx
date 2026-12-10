import type { ReactNode } from 'react'
import { segen } from './segen'

/**
 * Stellt den Text in der Auszeichnung von docx_lesen.py dar:
 * Absätze durch Leerzeile oder Zeilenumbruch, "# "/"## " Zwischenüberschrift, "> " Zitat, **fett**, _kursiv_.
 * Jeder Absatz bekommt eine Sprungmarke (#a1, #a2 …).
 */
export function SohbatText({ text, lang }: { text: string; lang: string }) {
  const bloecke = text.split(/\n+/).map((z) => z.trimEnd()).filter((z) => z.trim())
  let nr = 0
  return (
    <div className="txt" lang={lang}>
      {bloecke.map((z, i) => {
        if (/^#{1,3}\s/.test(z)) return <h2 key={i}>{inline(z.replace(/^#+\s*/, ''))}</h2>
        if (z.startsWith('>')) return <blockquote key={i}>{inline(z.replace(/^>\s?/, ''))}</blockquote>
        nr++
        return (
          <p key={i} id={`a${nr}`}>
            <a className="pa" href={`#a${nr}`} aria-label={`¶ ${nr}`}>¶</a>
            {inline(z)}
          </p>
        )
      })}
    </div>
  )
}

function inline(s: string): ReactNode[] {
  const teile = s.split(/(\*\*[^*]+\*\*|(?<![\p{L}\p{N}])_[^_]+_(?![\p{L}\p{N}]))/u)
  return teile.map((t, i) => {
    if (t.startsWith('**') && t.endsWith('**') && t.length > 4) return <strong key={i}>{segen(t.slice(2, -2))}</strong>
    if (t.startsWith('_') && t.endsWith('_') && t.length > 2) return <em key={i}>{segen(t.slice(1, -1))}</em>
    return <span key={i}>{segen(t)}</span>
  })
}
