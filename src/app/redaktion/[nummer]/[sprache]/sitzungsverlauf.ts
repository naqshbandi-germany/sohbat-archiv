/**
 * Verlauf dieser Sitzung im Editor (nur im Browser, nicht gespeichert): Momentaufnahmen von Titel und
 * Absätzen. „Rückgängig“/„Wiederherstellen“ gehen darin einen Schritt, die Liste springt beliebig weit
 * zurück, bis zum Sitzungsbeginn. Rein und ohne React, damit testbar.
 */
export type Stand = { titel: string; absaetze: string[] }
export type VerlaufEintrag = Stand & { zeit: number; was: string }
export type Verlauf = { eintraege: VerlaufEintrag[]; pos: number }

const MAX = 400

export function verlaufStart(stand: Stand, zeit: number, was = 'Sitzungsbeginn'): Verlauf {
  return { eintraege: [{ ...stand, zeit, was }], pos: 0 }
}

export const gleich = (a: Stand, b: Stand) =>
  a.titel === b.titel && a.absaetze.length === b.absaetze.length && a.absaetze.every((x, i) => x === b.absaetze[i])

/** Neuen Stand festhalten (verwirft, was nach der aktuellen Position lag). Unverändert: derselbe Verlauf. */
export function festhalten(v: Verlauf, stand: Stand, zeit: number, was?: string): Verlauf {
  const jetzt = v.eintraege[v.pos]
  if (gleich(jetzt, stand)) return v
  let eintraege = [...v.eintraege.slice(0, v.pos + 1), { ...stand, zeit, was: was ?? beschreiben(jetzt, stand) }]
  // sehr lange Sitzungen: den Sitzungsbeginn behalten, die ältesten Zwischenschritte weglassen
  if (eintraege.length > MAX) eintraege = [eintraege[0], ...eintraege.slice(eintraege.length - MAX + 1)]
  return { eintraege, pos: eintraege.length - 1 }
}

export const kannZurueck = (v: Verlauf) => v.pos > 0
export const kannVor = (v: Verlauf) => v.pos < v.eintraege.length - 1
export const springen = (v: Verlauf, pos: number): Verlauf => ({ ...v, pos: Math.max(0, Math.min(v.eintraege.length - 1, pos)) })

const liste = (n: number[]) => (n.length <= 3 ? n.join(', ') : `${n.slice(0, 3).join(', ')} …`)

/** Kurzbeschreibung der Änderung von a nach b, z. B. „Absatz 5 geändert“ */
export function beschreiben(a: Stand, b: Stand): string {
  const teile: string[] = []
  if (a.titel !== b.titel) teile.push('Titel geändert')
  if (a.absaetze.length === b.absaetze.length) {
    const n = a.absaetze.flatMap((x, i) => (x === b.absaetze[i] ? [] : [i + 1]))
    if (n.length === 1) teile.push(`Absatz ${n[0]} geändert`)
    else if (n.length > 1) teile.push(`Absätze ${liste(n)} geändert`)
  } else {
    // erster abweichender Absatz von vorn
    let i = 0
    while (i < a.absaetze.length && i < b.absaetze.length && a.absaetze[i] === b.absaetze[i]) i++
    const diff = b.absaetze.length - a.absaetze.length
    if (diff > 0) teile.push(diff === 1 ? `Absatz ${i + 1} geteilt` : `${diff} Absätze ab ${i + 1} eingefügt`)
    else teile.push(diff === -1 ? `Absätze ${i + 1}/${i + 2} verbunden` : `${-diff} Absätze ab ${i + 1} entfernt`)
  }
  return teile.join(' · ') || 'Änderung'
}

/** „gerade eben“, „vor 40 s“, „vor 3 Min“, „um 14:32“ */
export function wann(zeit: number, jetzt: number): string {
  const s = Math.round((jetzt - zeit) / 1000)
  if (s < 10) return 'gerade eben'
  if (s < 60) return `vor ${s} s`
  if (s < 60 * 60) return `vor ${Math.floor(s / 60)} Min`
  return `um ${new Date(zeit).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`
}
