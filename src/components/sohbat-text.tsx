import type { ReactNode } from 'react'
import { segen } from './segen'
import { richtung } from '@/lib/i18n'

/**
 * Stellt den Text in der Auszeichnung von docx_lesen.py dar:
 * Absätze durch Leerzeile oder Zeilenumbruch, "# "/"## " Zwischenüberschrift, "> " Zitat, **fett**, _kursiv_.
 * Jeder Absatz bekommt eine Sprungmarke (#a1, #a2 …).
 */
export function SohbatText({ text, lang }: { text: string; lang: string }) {
  const bloecke = text.split(/\n+/).map((z) => z.trimEnd()).filter((z) => z.trim())
  let nr = 0
  return (
    <div className="txt" lang={lang} dir={richtung(lang)}>
      {bloecke.map((z, i) => {
        if (/^#{1,3}\s/.test(z)) return <h2 key={i}>{inline(z.replace(/^#+\s*/, ''))}</h2>
        if (z.startsWith('>')) {
          // Quellenangabe direkt unter einem Zitat („(Hadith Qudsi)“, „(Quran 2:255)“) mit einfachem Zeilenumbruch anhängen
          if (i > 0 && bloecke[i - 1].startsWith('>') && istQuelle(z) && !istQuelle(bloecke[i - 1])) return null
          const q = bloecke[i + 1]
          const quelle = q?.startsWith('>') && istQuelle(q) && !istQuelle(z) ? q : null
          return (
            <blockquote key={i}>
              {inline(z.replace(/^>\s?/, ''))}
              {quelle && <><br /><span className="quelle">{inline(quelle.replace(/^>\s?/, ''))}</span></>}
            </blockquote>
          )
        }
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

/** Zitatzeile, die nur eine Quellenangabe in Klammern ist, z. B. „> (Hadith Qudsi)“ oder „> _(Sure 2, Vers 255)_“. */
export function istQuelle(z: string) {
  const t = z.replace(/^>\s?/, '').replace(/^[*_]+|[*_]+$/g, '').trim()
  return t.length <= 120 && /^[(\[].*[)\]]\.?$/.test(t)
}

function inline(s: string): ReactNode[] {
  const teile = s.split(/(\*\*[^*]+\*\*|(?<![\p{L}\p{N}])_[^_]+_(?![\p{L}\p{N}]))/u)
  return teile.map((t, i) => {
    if (t.startsWith('**') && t.endsWith('**') && t.length > 4) return <strong key={i}>{segen(t.slice(2, -2))}</strong>
    if (t.startsWith('_') && t.endsWith('_') && t.length > 2) return <em key={i}>{segen(t.slice(1, -1))}</em>
    return <span key={i}>{segen(t)}</span>
  })
}
