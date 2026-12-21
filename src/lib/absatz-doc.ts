import type { Glossar } from './glossar'

/**
 * Umwandlung eines gespeicherten Absatzes (eine Zeile in der Auszeichnung von sohbat-text.tsx)
 * in ein Tiptap-Dokument und zurück. Verlustfrei für alles, was der Renderer kennt:
 * "> " Zitat, "# "/"## " Überschrift (bleiben als Präfix am Absatz), **fett**, _kursiv_.
 * Glossarbegriffe werden beim Einlesen erkannt (Knoten „begriff“) und beim Schreiben wieder zu Text;
 * im gespeicherten Text gibt es dafür keine eigene Auszeichnung.
 *
 * Rein, ohne Tiptap-Import: das JSON hat dieselbe Form wie Tiptaps JSONContent.
 */
export type Marke = { type: 'italic' | 'bold' }
export type InlineKnoten =
  | { type: 'text'; text: string; marks?: Marke[] }
  | { type: 'begriff'; attrs: { id: string; text: string }; marks?: Marke[] }
export type AbsatzDoc = {
  type: 'doc'
  content: [{ type: 'paragraph'; attrs: { praefix: string }; content?: InlineKnoten[] }]
}

/** Präfix eines Absatzes: Zitat ("> " oder ">"), Überschrift ("# ", "## ", "### ") */
export function praefixVon(z: string): string {
  const m = /^(#{1,3}\s|>\s?)/.exec(z)
  return m ? m[1] : ''
}
export const istZitat = (praefix: string) => praefix.startsWith('>')
export const istUeberschrift = (praefix: string) => praefix.startsWith('#')

// dieselbe Zerlegung wie inline() in sohbat-text.tsx
const INLINE = /(\*\*[^*]+\*\*|(?<![\p{L}\p{N}])_[^_]+_(?![\p{L}\p{N}]))/u

export function absatzZuDoc(absatz: string, g: Glossar | null): AbsatzDoc {
  const praefix = praefixVon(absatz)
  const rest = absatz.slice(praefix.length)
  const content: InlineKnoten[] = []
  // split mit Klammergruppe: ungerade Stellen sind die Treffer (fett oder kursiv)
  rest.split(INLINE).forEach((teil, i) => {
    if (!teil) return
    if (i % 2 === 0) return content.push(...mitBegriffen(teil, undefined, g))
    const fett = teil.startsWith('**')
    content.push(...mitBegriffen(fett ? teil.slice(2, -2) : teil.slice(1, -1), [{ type: fett ? 'bold' : 'italic' }], g))
  })
  return { type: 'doc', content: [{ type: 'paragraph', attrs: { praefix }, ...(content.length ? { content } : {}) }] }
}

function mitBegriffen(text: string, marks: Marke[] | undefined, g: Glossar | null): InlineKnoten[] {
  const m = marks ? { marks } : {}
  const out: InlineKnoten[] = []
  let pos = 0
  for (const t of g?.finde(text) ?? []) {
    if (t.start > pos) out.push({ type: 'text', text: text.slice(pos, t.start), ...m })
    out.push({ type: 'begriff', attrs: { id: t.eintrag.id, text: t.text }, ...m })
    pos = t.ende
  }
  if (pos < text.length) out.push({ type: 'text', text: text.slice(pos), ...m })
  return out
}

type JsonKnoten = { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string }[]; content?: JsonKnoten[] }

/** Tiptap-JSON (doc mit einem Absatz) → gespeicherte Zeile */
export function docZuAbsatz(doc: JsonKnoten): string {
  const p = doc.type === 'doc' ? doc.content?.[0] : doc
  if (!p) return ''
  const praefix = String(p.attrs?.praefix ?? '')
  // Läufe gleicher Auszeichnung zusammenfassen, damit _a_ und _b_ nebeneinander zu _ab_ werden
  const laeufe: { text: string; art: '' | 'i' | 'b' }[] = []
  for (const k of p.content ?? []) {
    const text = k.type === 'begriff' ? String(k.attrs?.text ?? '') : k.text ?? ''
    if (!text) continue
    const ms = (k.marks ?? []).map((x) => x.type)
    const art = ms.includes('bold') ? 'b' : ms.includes('italic') ? 'i' : ''
    const letzt = laeufe[laeufe.length - 1]
    if (letzt && letzt.art === art) letzt.text += text
    else laeufe.push({ text, art })
  }
  return praefix + laeufe.map((l) => (l.art === 'b' ? `**${l.text}**` : l.art === 'i' ? `_${l.text}_` : l.text)).join('')
}
