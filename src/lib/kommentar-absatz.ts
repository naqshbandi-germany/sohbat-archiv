/** Ordnet Kommentare den Absätzen einer Fassung zu (rein, ohne React) */
const glatt = (s: string) => s.replace(/[*_#>]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
const woerter = (s: string) => new Set(glatt(s).match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? [])

/**
 * Absatz, in dem die kommentierte Stelle steht; null: gehört zum Titel bzw. zum ganzen Text.
 * Wurde die Stelle inzwischen umformuliert, zählt der Absatz, der noch die meisten ihrer Wörter enthält.
 */
export function absatzVon(k: { zitat: string | null; absatz: number | null }, absaetze: string[]): number | null {
  if (k.absatz != null) return Math.min(k.absatz, absaetze.length - 1)
  const z = k.zitat ? glatt(k.zitat) : ''
  if (!z) return null
  const i = absaetze.findIndex((a) => glatt(a).includes(z.slice(0, 60)))
  if (i >= 0) return i
  const w = woerter(z)
  if (w.size < 3) return null
  let best = -1, max = 0
  absaetze.forEach((a, j) => {
    const da = woerter(a)
    const n = [...w].filter((x) => da.has(x)).length
    if (n > max) { max = n; best = j }
  })
  return max / w.size >= 0.5 ? best : null
}
