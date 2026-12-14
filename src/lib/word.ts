import 'server-only'
import JSZip from 'jszip'
import {
  AlignmentType, CommentRangeEnd, CommentRangeStart, CommentReference, Document, Packer, Paragraph, TextRun,
  type ParagraphChild,
} from 'docx'

/*
 * Word-Weg der Redaktion. Der Text einer Fassung ist in derselben Auszeichnung gespeichert wie im Web-Editor:
 * Absätze, "> " für Zitate, "# " für Zwischenüberschriften, **fett**, _kursiv_.
 * Export: Titel (Formatvorlage „Titel“), Angaben (Untertitel), Absätze; offene Kommentare als Word-Kommentare.
 * Import: dasselbe zurück; nachverfolgte Änderungen gelten als angenommen, gelöschte Kommentare als erledigt.
 */

export const PROP_FASSUNG = 'SohbatFassung'
export const PROP_STAND = 'SohbatStand'

export type WordKommentar = { text: string; autor: string; zitat: string | null; absatz: number | null; datum?: Date }

type Teil = { text: string; b: boolean; i: boolean }

/** **fett** und _kursiv_ in Teile zerlegen (wie components/sohbat-text.tsx). */
function teile(s: string): Teil[] {
  return s.split(/(\*\*[^*]+\*\*|(?<![\p{L}\p{N}])_[^_]+_(?![\p{L}\p{N}]))/u).filter(Boolean).map((t) => {
    if (t.startsWith('**') && t.endsWith('**') && t.length > 4) return { text: t.slice(2, -2), b: true, i: false }
    if (t.startsWith('_') && t.endsWith('_') && t.length > 2) return { text: t.slice(1, -1), b: false, i: true }
    return { text: t, b: false, i: false }
  })
}

type Block = { art: 'titel' | 'untertitel' | 'ueberschrift' | 'zitat' | 'absatz'; teile: Teil[] }

const glatt = (s: string) => s.replace(/[*_#>]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Erzeugt das Word-Dokument einer Fassung. */
export async function wordErzeugen(o: {
  titel: string; angaben: string; text: string; sprache: string; fassungId: string; stand: string; kommentare: WordKommentar[]
}) {
  const bloecke: Block[] = [
    { art: 'titel', teile: [{ text: o.titel, b: false, i: false }] },
    { art: 'untertitel', teile: [{ text: o.angaben, b: false, i: false }] },
    ...o.text.split(/\n+/).map((z) => z.trim()).filter(Boolean).map((z): Block => {
      if (/^#{1,3}\s/.test(z)) return { art: 'ueberschrift', teile: teile(z.replace(/^#+\s*/, '')) }
      if (z.startsWith('>')) return { art: 'zitat', teile: teile(z.replace(/^>\s?/, '')) }
      return { art: 'absatz', teile: teile(z) }
    }),
  ]
  const KOPF = 2 // Titel und Untertitel vor dem Text
  const rtl = o.sprache === 'ar' // Schreibrichtung von rechts nach links

  // Kommentare an Textstellen verankern: [Block, Start, Ende] in Zeichen des sichtbaren Textes
  const anker = o.kommentare.map((k) => {
    const plain = bloecke.map((b) => b.teile.map((t) => t.text).join(''))
    if (k.zitat) {
      for (let i = 0; i < plain.length; i++) {
        const p = plain[i].indexOf(k.zitat)
        if (p >= 0) return { block: i, von: p, bis: p + k.zitat.length }
      }
      const z = glatt(k.zitat).slice(0, 60)
      const i = z ? plain.findIndex((p) => glatt(p).includes(z)) : -1
      if (i >= 0) return { block: i, von: 0, bis: plain[i].length }
    }
    if (k.absatz != null && bloecke[k.absatz + KOPF]) return { block: k.absatz + KOPF, von: 0, bis: plain[k.absatz + KOPF].length }
    return { block: 0, von: 0, bis: plain[0].length }
  })

  const absaetze = bloecke.map((b, bi) => {
    const len = b.teile.reduce((n, t) => n + t.text.length, 0)
    // Schnittstellen: Grenzen der Teile und Anfang/Ende der Kommentare
    const grenzen: { pos: number; t: Teil }[] = []
    let p0 = 0
    for (const t of b.teile) { grenzen.push({ pos: p0, t }); p0 += t.text.length }
    const starts = new Map<number, number[]>(), enden = new Map<number, number[]>()
    anker.forEach((a, id) => {
      if (a.block !== bi) return
      const bis = Math.max(a.bis, Math.min(len, a.von + 1))
      starts.set(a.von, [...(starts.get(a.von) ?? []), id])
      enden.set(bis, [...(enden.get(bis) ?? []), id])
    })
    const schnitte = [...new Set([0, len, ...grenzen.map((g) => g.pos), ...starts.keys(), ...enden.keys()])].sort((x, y) => x - y)
    const kinder: ParagraphChild[] = []
    const text = b.teile.map((t) => t.text).join('')
    schnitte.forEach((pos, k) => {
      for (const id of enden.get(pos) ?? []) kinder.push(new CommentRangeEnd(id), new TextRun({ children: [new CommentReference(id)] }))
      for (const id of starts.get(pos) ?? []) kinder.push(new CommentRangeStart(id))
      const naechste = schnitte[k + 1]
      if (naechste == null || naechste <= pos) return
      const t = [...grenzen].reverse().find((g) => g.pos <= pos)!.t
      kinder.push(new TextRun({ text: text.slice(pos, naechste), bold: t.b, italics: t.i, rightToLeft: rtl, language: { value: o.sprache, ...(rtl && { bidirectional: o.sprache }) } }))
    })
    const stil = { titel: 'Title', untertitel: 'Subtitle', ueberschrift: 'Heading2', zitat: 'Quote', absatz: undefined }[b.art]
    return new Paragraph({ style: stil, children: kinder, bidirectional: rtl })
  })

  const doc = new Document({
    creator: 'Sohbat-Archiv',
    title: o.titel,
    customProperties: [{ name: PROP_FASSUNG, value: o.fassungId }, { name: PROP_STAND, value: o.stand }],
    styles: {
      default: { document: { run: { font: 'Calibri', size: 24 }, paragraph: { spacing: { after: 160, line: 300 } } } },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { size: 40, bold: true }, paragraph: { spacing: { after: 80 } } },
        { id: 'Subtitle', name: 'Subtitle', basedOn: 'Normal', next: 'Normal', run: { size: 20, color: '5B6478' }, paragraph: { spacing: { after: 320 } } },
        { id: 'Heading2', name: 'heading 2', basedOn: 'Normal', next: 'Normal', run: { size: 28, bold: true }, paragraph: { spacing: { before: 240, after: 120 } } },
        { id: 'Quote', name: 'Quote', basedOn: 'Normal', next: 'Normal', run: { italics: true }, paragraph: { indent: { left: 567, right: 567 }, alignment: AlignmentType.LEFT } },
      ],
    },
    comments: {
      children: o.kommentare.map((k, id) => ({
        id, author: k.autor, initials: k.autor.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase(), date: k.datum ?? new Date(),
        children: k.text.split(/\n+/).map((z) => new Paragraph(z)),
      })),
    },
    sections: [{ children: absaetze }],
  })
  return Packer.toBuffer(doc)
}

// ---------------------------------------------------------------- Lesen

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const xmlText = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m)
const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1]
const an = (rPr: string, el: string) => {
  const m = rPr.match(new RegExp(`<w:${el}(\\s[^>]*)?/>`))
  return !!m && !/w:val="(0|false|none)"/.test(m[1] ?? '')
}

/** Text eines Laufs (w:r): w:t, Tabulatoren und Umbrüche als Leerzeichen. */
function laufText(r: string) {
  let s = ''
  for (const m of r.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>|<w:noBreakHyphen\/>|<w:softHyphen\/>/g)) {
    if (m[1] != null) s += xmlText(m[1])
    else if (m[2]) s += ' '
    else if (m[0].includes('noBreakHyphen')) s += '-'
  }
  return s
}

/** Teile wieder zu **fett** / _kursiv_ zusammensetzen; Leerzeichen bleiben außerhalb der Zeichen. */
function auszeichnen(ts: Teil[]) {
  const z: Teil[] = []
  for (const t of ts) {
    const l = z[z.length - 1]
    if (l && l.b === t.b && l.i === t.i) l.text += t.text
    else z.push({ ...t })
  }
  return z.map((t) => {
    if (!t.b && !t.i) return t.text
    const m = t.text.match(/^(\s*)([\s\S]*?)(\s*)$/)!
    if (!m[2]) return t.text
    const mk = t.b ? '**' : '_'
    return `${m[1]}${mk}${m[2]}${mk}${m[3]}`
  }).join('').replace(/[ \t]+/g, ' ')
    // WhatsApp-Fett mit einem Sternchen (*fett*) wie **fett** behandeln
    .replace(/(?<![\p{L}\p{N}*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\p{L}\p{N}*])/gu, '**$1**')
    .trim()
}

export type WordInhalt = {
  titel: string | null
  /** am Anfang erkannte und übersprungene Kopfzeilen */
  kopf: string[]
  absaetze: string[]
  kommentare: (WordKommentar & { erledigt: boolean; antwort: boolean })[]
  eigenschaften: Record<string, string>
}

export async function wordLesen(daten: ArrayBuffer | Uint8Array): Promise<WordInhalt> {
  const zip = await JSZip.loadAsync(daten)
  const lies = async (p: string) => (await zip.file(p)?.async('string')) ?? ''
  let doc = await lies('word/document.xml')
  if (!doc) throw new Error('Das ist keine Word-Datei (.docx).')
  // nachverfolgte Änderungen: Löschungen und verschobene Herkunft entfernen, Einfügungen behalten
  doc = doc.replace(/<w:del\b[^>]*\/>/g, '').replace(/<w:del\b[\s\S]*?<\/w:del>/g, '').replace(/<w:moveFrom\b[\s\S]*?<\/w:moveFrom>/g, '')
  const body = doc.match(/<w:body>([\s\S]*)<\/w:body>/)?.[1] ?? doc

  const bloecke: { stil: string; teile: Teil[] }[] = []
  const zitate = new Map<string, { block: number; text: string; offen: boolean }>()
  for (const p of body.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? []) {
    const stil = (p.match(/<w:pStyle w:val="([^"]+)"/)?.[1] ?? '').toLowerCase()
    const ts: Teil[] = []
    const nr = bloecke.length
    for (const m of p.matchAll(/<w:commentRangeStart\b[^>]*\/>|<w:commentRangeEnd\b[^>]*\/>|<w:r\b[\s\S]*?<\/w:r>/g)) {
      const tag = m[0]
      if (tag.startsWith('<w:commentRangeStart')) { zitate.set(attr(tag, 'w:id')!, { block: nr, text: '', offen: true }); continue }
      if (tag.startsWith('<w:commentRangeEnd')) { const z = zitate.get(attr(tag, 'w:id')!); if (z) z.offen = false; continue }
      const text = laufText(tag)
      if (!text) continue
      const rPr = tag.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/)?.[1] ?? ''
      ts.push({ text, b: an(rPr, 'b'), i: an(rPr, 'i') })
      for (const z of zitate.values()) if (z.offen) z.text += text
    }
    for (const z of zitate.values()) if (z.offen && z.text) z.text += ' '
    bloecke.push({ stil, teile: ts })
  }

  let titel: string | null = null
  const kopf: string[] = []
  const absaetze: string[] = []
  const absatzVon = new Map<number, number>() // Blocknummer → Absatznummer
  const ohneZeichen = (t: string) => t.replace(/\*\*|(^|\s)_|_($|\s)/g, '$1$2').trim()
  const texte = bloecke.map((b) => auszeichnen(b.teile))
  const belegt = texte.map((t, i) => (t ? i : -1)).filter((i) => i >= 0)
  const hatTitelStil = bloecke.some((b) => /^(title|titel)$/.test(b.stil))
  let anfang = true // noch vor dem ersten Absatz des eigentlichen Textes
  for (const [i, b] of bloecke.entries()) {
    const text = texte[i]
    if (!text) continue
    if (/^(title|titel)$/.test(b.stil)) { titel ??= ohneZeichen(text); continue }
    if (/^(subtitle|untertitel)$/.test(b.stil)) continue
    if (anfang) {
      // Dateien aus dem Sohbat-Skill oder eigene Dateien: Titel als erste Überschrift bzw. erste Zeile,
      // darunter Kopfzeilen (Sprecher, Anlass/Datum/Ort, „Traduction française“). Die gehören nicht in den Text.
      const klar = ohneZeichen(text)
      const nachfolger = belegt.find((j) => j > i)
      const ersteZeile = belegt[0] === i
      const ueberschrift = /heading|berschrift/.test(b.stil)
      if (!hatTitelStil && titel == null && ersteZeile && klar.length <= 150 &&
          (/heading1|berschrift1/.test(b.stil) || (!/[.!?…:]$/.test(klar) && nachfolger != null && istKopfzeile(ohneZeichen(texte[nachfolger]))))) {
        titel = klar.replace(/^#+\s*/, ''); continue
      }
      // weitere kurze Überschriften am Anfang einer fremden Datei („Big Dhikr“, „Şeyh Hassan Sohbeti“) sind ebenfalls Kopf
      if (istKopfzeile(klar) || (!hatTitelStil && ueberschrift && klar.length <= 120 && klar.split(/\s+/).length <= 12 && !/[.!…]$/.test(klar))) {
        kopf.push(klar); continue
      }
      anfang = false
    }
    absatzVon.set(i, absaetze.length)
    // Überschriften- und Zitat-Formatvorlagen, auch in deutschem Word („berschrift2“, „Zitat“)
    if (/heading|berschrift/.test(b.stil)) absaetze.push('# ' + text)
    else if (/quote|zitat/.test(b.stil)) absaetze.push('> ' + text)
    else absaetze.push(text)
  }

  // Kommentare mit Erledigt-Status und Antworten (commentsExtended)
  const ext = await lies('word/commentsExtended.xml')
  const erledigt = new Set<string>(), antworten = new Set<string>()
  for (const m of ext.matchAll(/<w15:commentEx\b[^>]*\/>/g)) {
    const pid = attr(m[0], 'w15:paraId')
    if (!pid) continue
    if (attr(m[0], 'w15:done') === '1') erledigt.add(pid)
    if (attr(m[0], 'w15:paraIdParent')) antworten.add(pid)
  }
  const kommentare: WordInhalt['kommentare'] = []
  for (const m of (await lies('word/comments.xml')).matchAll(/<w:comment\b([^>]*)>([\s\S]*?)<\/w:comment>/g)) {
    const id = attr(m[1], 'w:id')!
    const paras = m[2].match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? []
    const text = paras.map((p) => [...p.matchAll(/<w:r\b[\s\S]*?<\/w:r>/g)].map((r) => laufText(r[0])).join('')).join('\n').trim()
    if (!text) continue
    const pid = paras.length ? attr(paras[paras.length - 1], 'w14:paraId') : undefined
    const z = zitate.get(id)
    const datum = attr(m[1], 'w:date')
    kommentare.push({
      text, autor: xmlText(attr(m[1], 'w:author') ?? ''), zitat: z?.text.trim() || null,
      absatz: z ? absatzVon.get(z.block) ?? null : null,
      erledigt: !!pid && erledigt.has(pid), antwort: !!pid && antworten.has(pid),
      datum: datum ? new Date(datum) : undefined,
    })
  }

  const eigenschaften: Record<string, string> = {}
  for (const m of (await lies('docProps/custom.xml')).matchAll(/<property\b[^>]*name="([^"]+)"[^>]*>\s*<vt:\w+>([\s\S]*?)<\/vt:\w+>/g)) {
    eigenschaften[m[1]] = xmlText(m[2])
  }
  return { titel, kopf, absaetze, kommentare, eigenschaften }
}

/** Kopfzeile einer Sohbat: „Sohbat Sheikh Hassan“, „Khatm, 3 décembre 2026, Schleiden“, „Traduction française“. */
export function istKopfzeile(t: string) {
  if (!t || t.length > 160) return false
  if (/^(sohbat|sohbet|صحبة)(\s|$)|\bsohbeti$/i.test(t)) return true
  if (/(übersetzung|translation|traduction|traduzione|çeviri|tercüme|traducción|ترجمة|transkription|transcription|trascrizione|transcripción)/i.test(t) && t.split(/\s+/).length <= 6) return true
  // Anlass, Datum, Ort: eine Jahreszahl und höchstens ein Satzzeichen am Ende, keine ganze Aussage
  return /(^|\D)(19|20)\d{2}(\D|$)|[٠-٩]{4}/.test(t) && t.split(/\s+/).length <= 14 && !/[.!?…]$/.test(t)
}

/** Vergleichsform: Leerraum und Leerzeichen an Auszeichnungen (*, _) zählen nicht. */
const vergleichsform = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*([*_])\s*/g, '$1').trim()

/**
 * Übernimmt Absätze, die sich nur in Leerzeichen oder der Lage der Auszeichnung unterscheiden, wortgleich
 * aus dem gespeicherten Text. So erzeugt ein Upload ohne echte Änderung auch keine neue Version.
 */
export function absaetzeZusammenfuehren(alt: string[], neu: string[]) {
  const bekannt = new Map<string, string>()
  for (const a of alt) if (!bekannt.has(vergleichsform(a))) bekannt.set(vergleichsform(a), a)
  return neu.map((n) => bekannt.get(vergleichsform(n)) ?? n)
}
