'use client'

/** Vorschaubild des Videos; fehlt es, bleibt die dunkle Fläche mit Abspiel-Symbol. */
export function Vorschaubild({ nummer }: { nummer: string }) {
  return <img src={`/vorschaubild/${nummer}`} alt="" loading="lazy" width={1280} height={720} onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} />
}
