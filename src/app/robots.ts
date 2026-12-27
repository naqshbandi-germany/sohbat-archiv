import type { MetadataRoute } from 'next'

// Solange NICHT_INDEXIEREN=1 gesetzt ist (z. B. vor dem offiziellen Start), sollen Suchmaschinen nichts aufnehmen.
// Adressen mit „?“ sind Filter und Suche: beliebig viele Kombinationen derselben Liste, jede kostet Rechenzeit.
export default function robots(): MetadataRoute.Robots {
  if (process.env.NICHT_INDEXIEREN === '1') return { rules: { userAgent: '*', disallow: '/' } }
  return { rules: { userAgent: '*', allow: '/', disallow: ['/redaktion', '/datei', '/*?'] } }
}
