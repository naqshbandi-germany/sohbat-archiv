'use client'

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { EditorContent, Extension, Node, mergeAttributes, useEditor, type Editor } from '@tiptap/react'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import Italic from '@tiptap/extension-italic'
import Bold from '@tiptap/extension-bold'
import type { Mark, Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { SPRACHEN } from '@/lib/i18n'
import { begriffIn, glossarFuer, type Glossar, type GlossarEintrag } from '@/lib/glossar'
import { absatzZuDoc, docZuAbsatz, istZitat } from '@/lib/absatz-doc'

/**
 * Ein Absatz der Übersetzung als kleiner Tiptap-Editor (eine Zeile im Raster neben dem Original).
 *
 * - Glossarbegriffe sind Knoten („begriff“): hinterlegt, nicht zeichenweise änderbar, nur als Ganzes löschbar.
 *   Klick öffnet die Glossarangabe. Im gespeicherten Text bleiben sie gewöhnlicher Text.
 * - Autokorrektur: Eine getippte Variante (Koran, Qur’an …) wird am Wortende durch den Begriff ersetzt,
 *   mit kurzem Hinweis und „Rückgängig“ (auch Strg+Z direkt danach).
 * - Kein eigener Tiptap-Verlauf: Strg+Z/Strg+Y gehen an den Sitzungsverlauf des ganzen Editors
 *   (sitzungsverlauf.ts), damit nicht zwei Verläufe gegeneinander arbeiten.
 * - Enter teilt den Absatz, Rücktaste am Anfang verbindet ihn mit dem vorigen.
 */

export type Fokus = { i: number; pos: 'start' | 'ende' | number; n: number }
export type FormatZustand = { kursiv: boolean; zitat: boolean }
export type AbsatzApi = {
  aendern(i: number, wert: string): void
  teilen(i: number, vorher: string, nachher: string, dazwischen?: string[]): void
  /** Absatz j an den vorigen anhängen */
  verbinden(j: number): void
  wechseln(i: number, richtung: -1 | 1): void
  rueckgaengig(): void
  wiederherstellen(): void
  /** true, wenn der Begriff sonst nirgends im Text vorkommt (für „kursiv bei erster Nennung“) */
  ersteNennung(id: string, i: number): boolean
  registrieren(i: number, editor: Editor | null): void
  zustand(i: number, z: FormatZustand): void
  waehlerOeffnen(i: number | null): void
  festhalten(): void
}

// ---------- Schema ----------

const Begriff = Node.create({
  name: 'begriff',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      id: { default: '', parseHTML: (el) => el.getAttribute('data-begriff') ?? '', renderHTML: (a) => ({ 'data-begriff': a.id }) },
      text: { default: '', parseHTML: (el) => el.textContent ?? '', renderHTML: () => ({}) },
    }
  },
  parseHTML: () => [{ tag: 'span[data-begriff]' }],
  renderHTML({ HTMLAttributes, node }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'gb' }), node.attrs.text]
  },
  renderText: ({ node }) => node.attrs.text,
})

// genau ein Absatz je Editor
const EinAbsatz = Document.extend({ content: 'paragraph' })
const Absatz = Paragraph.extend({
  addAttributes() {
    return {
      praefix: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-praefix') ?? '',
        renderHTML: (a) => (a.praefix ? { 'data-praefix': a.praefix } : {}),
      },
    }
  },
})
// fett und kursiv schließen sich aus (die Auszeichnung kennt keine Verschachtelung); keine Markdown-Eingaberegeln
const Kursiv = Italic.extend({ excludes: 'bold', addInputRules: () => [], addPasteRules: () => [] })
const Fett = Bold.extend({ excludes: 'italic', addInputRules: () => [], addPasteRules: () => [], addKeyboardShortcuts: () => ({}) })
/** Schema des Absatz-Editors (auch für Tests) */
export const SCHEMA_ERWEITERUNGEN = [EinAbsatz, Absatz, Text, Kursiv, Fett, Begriff]

// ---------- Text des Absatzes mit Positionen (Begriffe zählen mit ihrem Text) ----------

type Karte = { text: string; vor: number[]; nach: number[]; marken: string[]; marks: (readonly Mark[])[] }

function textKarte(p: PMNode, start: number, bis = Infinity): Karte {
  const k: Karte = { text: '', vor: [], nach: [], marken: [], marks: [] }
  p.forEach((kind, offset) => {
    const pos = start + offset
    if (pos >= bis) return
    const mk = kind.marks.map((m) => m.type.name).sort().join(',')
    if (kind.isText) {
      const t = kind.text!.slice(0, Math.max(0, bis - pos))
      for (let j = 0; j < t.length; j++) { k.vor.push(pos + j); k.nach.push(pos + j + 1); k.marken.push(mk); k.marks.push(kind.marks) }
      k.text += t
    } else {
      const t = kind.type.name === 'begriff' ? String(kind.attrs.text) : '\uFFFC'
      for (let j = 0; j < t.length; j++) {
        k.vor.push(j === 0 ? pos : -1); k.nach.push(j === t.length - 1 ? pos + 1 : -1); k.marken.push(mk); k.marks.push(kind.marks)
      }
      k.text += t
    }
  })
  return k
}

/** Bereich [s, e) der Karte als Dokumentpositionen, nur wenn er auf Knotengrenzen liegt und einheitlich ausgezeichnet ist */
function bereich(k: Karte, s: number, e: number) {
  const von = k.vor[s], bis = k.nach[e - 1]
  if (von == null || bis == null || von < 0 || bis < 0) return null
  for (let j = s + 1; j < e; j++) if (k.marken[j] !== k.marken[s]) return null
  return { von, bis, marks: k.marks[s] }
}

/** Erkennt Begriffe, die (noch) als Text im Absatz stehen, z. B. nach dem Einfügen oder beim Verlassen. */
function schuetzen(view: EditorView, g: Glossar) {
  const { state } = view
  const k = textKarte(state.doc.firstChild!, 1)
  const typ = state.schema.nodes.begriff
  const tr = state.tr
  for (const t of g.finde(k.text).reverse()) {
    const b = bereich(k, t.start, t.ende)
    if (!b) continue
    const n = state.doc.nodeAt(b.von)
    if (n?.type === typ && b.bis === b.von + 1 && n.attrs.id === t.eintrag.id) continue
    tr.replaceWith(b.von, b.bis, typ.create({ id: t.eintrag.id, text: t.text }, null, b.marks))
  }
  if (tr.docChanged) view.dispatch(tr.setMeta('schutz', true))
}

/** Bereich im Absatztext → Dokumentpositionen; angeschnittene Begriffe zählen ganz */
function docBereich(k: Karte, start: number, ende: number) {
  let s = start, e = ende - 1
  while (s > 0 && k.vor[s] < 0) s--
  while (e < k.nach.length - 1 && k.nach[e] < 0) e++
  const von = k.vor[s], bis = k.nach[e]
  return von >= 0 && bis > von ? { von, bis } : null
}

/** Setzt [start, ende) des Absatztexts kursiv („Kursiv aus Original übertragen“) */
export function kursivSetzen(ed: Editor, start: number, ende: number) {
  const b = docBereich(textKarte(ed.state.doc.firstChild!, 1), start, ende)
  if (!b) return false
  ed.view.dispatch(ed.state.tr.addMark(b.von, b.bis, ed.state.schema.marks.italic.create()))
  return true
}

/** Absatztext und Auswahl darin; null, wenn nichts ausgewählt ist */
export function auswahlImText(ed: Editor): { text: string; start: number; ende: number } | null {
  const { from, to, empty } = ed.state.selection
  if (empty) return null
  const k = textKarte(ed.state.doc.firstChild!, 1)
  const start = k.vor.findIndex((v) => v >= from)
  let ende = k.nach.length
  while (ende > 0 && (k.nach[ende - 1] < 0 || k.nach[ende - 1] > to)) ende--
  return start >= 0 && start < ende ? { text: k.text, start, ende } : null
}

// Hervorhebung der vorgeschlagenen Stelle (nur Anzeige, nicht im Text)
const markeKey = new PluginKey<DecorationSet>('marke')
const MarkeAnzeigen = Extension.create({
  name: 'marke',
  addProseMirrorPlugins: () => [new Plugin<DecorationSet>({
    key: markeKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, alt) {
        const m = tr.getMeta(markeKey) as { von: number; bis: number } | 'weg' | undefined
        if (m === 'weg') return DecorationSet.empty
        if (m) return DecorationSet.create(tr.doc, [Decoration.inline(m.von, m.bis, { class: 'kt-marke' })])
        return alt.map(tr.mapping, tr.doc)
      },
    },
    props: { decorations: (state) => markeKey.getState(state) },
  })],
})

const WORTENDE = /^[\s\p{P}\p{S}]$/u
const IM_WORT = /^['’ʼ‘`´\-‐]$/u

type Korrektur = { pos: number; getippt: string; begriff: string; marks: readonly Mark[]; sauber: boolean }
type Popup = { pos: number; id: string; x: number; y: number }

type Props = {
  index: number
  wert: string
  sprache: string
  bearbeitbar: boolean
  fokus: Fokus | null
  waehler: boolean
  api: AbsatzApi
  /** Durchgang „Kursiv aus Original“ läuft: Klick auf einen Begriff öffnet dann kein Glossar */
  durchgang: boolean
  /** Fenster des Durchgangs, wenn er gerade in diesem Absatz steht, und die Stelle dazu (null: nicht gefunden) */
  marke: { start: number; ende: number } | null
  fenster: ReactNode
}

export const AbsatzEditor = memo(function AbsatzEditor(p: Props) {
  const g = glossarFuer(p.sprache)
  const ctx = useRef(p)
  ctx.current = p
  const letzter = useRef(p.wert)
  const huelle = useRef<HTMLDivElement>(null)
  const [korr, setKorr] = useState<Korrektur | null>(null)
  const korrRef = useRef<Korrektur | null>(null)
  korrRef.current = korr
  const [popup, setPopup] = useState<Popup | null>(null)

  const korrekturZuruecknehmen = (ed: Editor) => {
    const k = korrRef.current
    if (!k) return false
    const n = ed.state.doc.nodeAt(k.pos)
    setKorr(null)
    if (n?.type.name !== 'begriff') return false
    ed.view.dispatch(ed.state.tr.replaceWith(k.pos, k.pos + 1, ed.state.schema.text(k.getippt, k.marks)).setMeta('korrektur', 'zurueck'))
    ed.commands.focus()
    return true
  }

  const extensions = useMemo(() => [
    ...SCHEMA_ERWEITERUNGEN,
    MarkeAnzeigen,
    Extension.create({
      name: 'steuerung',
      addKeyboardShortcuts() {
        const c = () => ctx.current
        const leer = (ed: Editor) => ed.state.selection.empty
        return {
          'Mod-z': ({ editor }) => {
            if (korrRef.current?.sauber && korrekturZuruecknehmen(editor)) return true
            c().api.rueckgaengig(); return true
          },
          'Mod-y': () => { c().api.wiederherstellen(); return true },
          'Shift-Mod-z': () => { c().api.wiederherstellen(); return true },
          Enter: ({ editor }) => {
            const { from, to } = editor.state.selection
            const doc = editor.state.doc
            const vor = docZuAbsatz(doc.cut(0, from).toJSON())
            const nachDoc = doc.cut(to).toJSON()
            // Überschriften gehen nicht auf den neuen Absatz über, Zitate schon
            if (String(nachDoc.content?.[0]?.attrs?.praefix ?? '').startsWith('#')) nachDoc.content[0].attrs.praefix = ''
            c().api.teilen(c().index, vor, docZuAbsatz(nachDoc))
            return true
          },
          'Shift-Enter': () => true,
          Backspace: ({ editor }) => {
            const { $from } = editor.state.selection
            if (!leer(editor) || $from.parentOffset !== 0) return false
            if ($from.parent.attrs.praefix) return editor.commands.updateAttributes('paragraph', { praefix: '' })
            if (c().index > 0) c().api.verbinden(c().index)
            return true
          },
          Delete: ({ editor }) => {
            const { $from } = editor.state.selection
            if (!leer(editor) || $from.parentOffset !== $from.parent.content.size) return false
            c().api.verbinden(c().index + 1)
            return true
          },
          ArrowUp: ({ editor }) => {
            if (!leer(editor) || editor.state.selection.from > 1) return false
            c().api.wechseln(c().index, -1); return true
          },
          ArrowDown: ({ editor }) => {
            if (!leer(editor) || editor.state.selection.to < editor.state.doc.content.size - 1) return false
            c().api.wechseln(c().index, 1); return true
          },
          Escape: () => { setPopup(null); setKorr(null); return false },
        }
      },
    }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [])

  const editor = useEditor({
    immediatelyRender: false,
    extensions,
    content: absatzZuDoc(p.wert, g),
    editable: p.bearbeitbar,
    editorProps: {
      attributes: { class: 'abs-tt', spellcheck: 'true' },
      handleTextInput(view, from, to, text) {
        // Autokorrektur am Wortende. Mehrere Zeichen auf einmal (Autovervollständigung, Diktat):
        // erst den Rest einfügen, dann das letzte Zeichen wie getippt behandeln.
        const letztes = text.slice(-1)
        if (!WORTENDE.test(letztes) || IM_WORT.test(letztes)) return false
        if (text.length > 1) {
          view.dispatch(view.state.tr.insertText(text.slice(0, -1), from, to))
          const pos = view.state.selection.from
          if (!korrigieren(view, pos, letztes)) view.dispatch(view.state.tr.insertText(letztes, pos, pos))
          return true
        }
        return from === to && korrigieren(view, from, text)
      },
      handleClickOn(view, _pos, node, nodePos) {
        if (node.type.name !== 'begriff' || ctx.current.durchgang) return false
        const h = huelle.current?.getBoundingClientRect()
        const c = view.coordsAtPos(nodePos)
        if (h) setPopup({ pos: nodePos, id: String(node.attrs.id), x: c.left - h.left, y: c.bottom - h.top + 6 })
        return false
      },
      handlePaste(view, event) {
        const text = event.clipboardData?.getData('text/plain') ?? ''
        const zeilen = text.replace(/\r\n?/g, '\n').split(/\n+/).map((z) => z.trim()).filter(Boolean)
        if (zeilen.length > 1) {
          // mehrere Absätze: an der Einfügestelle teilen und die Zeilen als eigene Absätze dazwischen setzen
          const { from, to } = view.state.selection
          const vor = docZuAbsatz(view.state.doc.cut(0, from).toJSON()) + zeilen[0]
          const rest = view.state.doc.cut(to).toJSON()
          rest.content[0].attrs = { praefix: '' }
          const nach = zeilen[zeilen.length - 1] + docZuAbsatz(rest)
          ctx.current.api.teilen(ctx.current.index, vor, nach, zeilen.slice(1, -1))
          return true
        }
        setTimeout(() => { if (!view.isDestroyed) schuetzen(view, g) }, 0)
        return false
      },
      handleDOMEvents: {
        beforeinput(_view, e) {
          // Rückgängig aus dem Browsermenü: an den Sitzungsverlauf
          if (e.inputType === 'historyUndo') { e.preventDefault(); ctx.current.api.rueckgaengig(); return true }
          if (e.inputType === 'historyRedo') { e.preventDefault(); ctx.current.api.wiederherstellen(); return true }
          return false
        },
      },
    },
    onUpdate({ editor }) {
      const v = docZuAbsatz(editor.getJSON())
      if (v === letzter.current) return
      letzter.current = v
      ctx.current.api.aendern(ctx.current.index, v)
    },
    onTransaction({ editor, transaction: tr }) {
      if (tr.docChanged && korrRef.current && tr.getMeta('korrektur') !== 'neu') {
        if (tr.getMeta('korrektur') === 'zurueck') return
        const k = korrRef.current
        setKorr({ ...k, pos: tr.mapping.map(k.pos), sauber: false })
      }
      if (editor.isFocused) melden(editor)
    },
    onFocus({ editor }) { melden(editor) },
    onBlur({ editor }) {
      schuetzen(editor.view, g)
      ctx.current.api.festhalten()
    },
  }, [])

  /** ersetzt das Wort vor `from` durch den Begriff und fügt das Wortende-Zeichen an; false: nichts zu tun */
  function korrigieren(view: EditorView, from: number, zeichen: string) {
    const k = textKarte(view.state.doc.firstChild!, 1, from)
    const r = g.korrekturAmEnde(k.text)
    if (!r) return false
    const b = bereich(k, r.start, r.ende)
    if (!b) return false
    const typ = view.state.schema.nodes.begriff
    const da = view.state.doc.nodeAt(b.von)
    if (da?.type === typ && b.bis === b.von + 1 && da.attrs.id === r.eintrag.id) return false
    let marks = b.marks
    const kursiv = view.state.schema.marks.italic
    if (r.eintrag.kursiv && !kursiv.isInSet(marks) && !marks.some((m) => m.type.name === 'bold') && ctx.current.api.ersteNennung(r.eintrag.id, ctx.current.index)) marks = kursiv.create().addToSet(marks)
    const tr = view.state.tr.replaceWith(b.von, b.bis, typ.create({ id: r.eintrag.id, text: r.begriff }, null, marks))
    tr.insertText(zeichen, tr.mapping.map(from))
    view.dispatch(tr.setMeta('korrektur', 'neu'))
    if (!r.still) setKorr({ pos: b.von, getippt: k.text.slice(r.start, r.ende), begriff: r.begriff, marks: b.marks, sauber: true })
    return true
  }

  function melden(ed: Editor) {
    ctx.current.api.zustand(ctx.current.index, { kursiv: ed.isActive('italic'), zitat: istZitat(String(ed.state.doc.firstChild?.attrs.praefix ?? '')) })
  }

  // anmelden beim Elterneditor (Werkzeugleiste, Fokuswechsel)
  useEffect(() => {
    if (!editor) return
    p.api.registrieren(p.index, editor)
    return () => p.api.registrieren(p.index, null)
  }, [editor, p.api, p.index])

  useEffect(() => { editor?.setEditable(p.bearbeitbar) }, [editor, p.bearbeitbar])

  // Wert von außen (Rückgängig, Teilen, Verbinden, Word): Inhalt ersetzen
  useEffect(() => {
    if (!editor || p.wert === letzter.current) return
    letzter.current = p.wert
    const sel = editor.state.selection.from
    editor.commands.setContent(absatzZuDoc(p.wert, g), { emitUpdate: false })
    setKorr(null)
    if (editor.isFocused) editor.commands.setTextSelection(Math.min(sel, editor.state.doc.content.size - 1))
  }, [editor, p.wert, g])

  // Durchgang „Kursiv aus Original“: Stelle hervorheben und das Fenster darunter setzen
  const [ort, setOrt] = useState<{ x: number; y: number } | null>(null)
  const mStart = p.marke?.start, mEnde = p.marke?.ende, hatFenster = !!p.fenster
  useLayoutEffect(() => {
    if (!editor || !hatFenster) return
    const view = editor.view
    const b = mStart != null && mEnde != null ? docBereich(textKarte(view.state.doc.firstChild!, 1), mStart, mEnde) : null
    view.dispatch(view.state.tr.setMeta(markeKey, b ?? 'weg'))
    const setzen = () => {
      const h = huelle.current?.getBoundingClientRect()
      if (!h) return
      // nicht gefunden: neben den Text (Kommentarspalte), damit man dort markieren kann; schmal: darunter
      if (!b) return setOrt(window.innerWidth > 1000 ? { x: h.width + 14, y: 0 } : { x: 0, y: h.height + 4 })
      const a = view.coordsAtPos(b.von), z = view.coordsAtPos(b.bis, -1)
      const x = z.top > a.top + 4 ? 0 : a.left - h.left
      setOrt({ x: Math.max(0, Math.min(x, h.width - 330)), y: z.bottom - h.top + 6 })
    }
    setzen()
    window.addEventListener('resize', setzen)
    return () => {
      window.removeEventListener('resize', setzen)
      if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(markeKey, 'weg'))
    }
  }, [editor, hatFenster, mStart, mEnde, p.wert])

  // Fokus auf Anforderung (nach Teilen, Verbinden, Pfeiltasten)
  useEffect(() => {
    const f = p.fokus
    if (!editor || !f || f.i !== p.index) return
    // erst nach dem Einhängen der Ansicht (neue Zeilen entstehen einen Moment später)
    const t = setTimeout(() => {
      if (editor.isDestroyed) return
      const ende = editor.state.doc.content.size - 1
      editor.commands.focus(f.pos === 'start' ? 1 : f.pos === 'ende' ? ende : Math.min(f.pos, ende))
    }, 0)
    return () => clearTimeout(t)
  }, [editor, p.fokus, p.index])

  // Hinweis zur Autokorrektur nach 4 s ausblenden
  useEffect(() => {
    if (!korr) return
    const t = setTimeout(() => setKorr(null), 4000)
    return () => clearTimeout(t)
  }, [korr?.getippt, korr?.pos]) // eslint-disable-line react-hooks/exhaustive-deps

  // Glossar-Popup schließen bei Klick daneben
  useEffect(() => {
    if (!popup) return
    const zu = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.gb-pop, .gb')) setPopup(null) }
    document.addEventListener('mousedown', zu)
    return () => document.removeEventListener('mousedown', zu)
  }, [popup])

  function einfuegen(e: GlossarEintrag) {
    if (!editor) return
    const { from, to } = editor.state.selection
    const marks = e.kursiv && p.api.ersteNennung(e.id, p.index) ? [{ type: 'italic' }] : undefined
    editor.chain().insertContentAt({ from, to }, { type: 'begriff', attrs: { id: e.id, text: begriffIn(e, p.sprache) }, ...(marks && { marks }) }).focus().run()
    p.api.waehlerOeffnen(null)
  }

  function entfernen(pp: Popup) {
    if (!editor) return
    const n = editor.state.doc.nodeAt(pp.pos)
    if (n?.type.name === 'begriff' && n.attrs.id === pp.id) editor.chain().deleteRange({ from: pp.pos, to: pp.pos + 1 }).focus().run()
    setPopup(null)
  }

  const eintrag = popup ? g.eintrag(popup.id) : undefined
  return (
    <div className="abs-feld" ref={huelle}>
      {editor ? <EditorContent editor={editor} /> : <div className="abs-tt abs-vorab">{p.wert}</div>}
      {p.bearbeitbar && editor && (
        <button type="button" className="abs-plus" title="Fachbegriff einfügen" aria-label={`Fachbegriff in Absatz ${p.index + 1} einfügen`}
          onMouseDown={(e) => e.preventDefault()} onClick={() => p.api.waehlerOeffnen(p.waehler ? null : p.index)}>+</button>
      )}
      {korr && (
        <div className="korr-hinweis" role="status">
          <span>{korr.getippt} → {korr.begriff}</span>
          <span aria-hidden="true">·</span>
          <button type="button" className="link" onMouseDown={(e) => e.preventDefault()} onClick={() => editor && korrekturZuruecknehmen(editor)}>Rückgängig</button>
        </div>
      )}
      {popup && eintrag && (
        <div className="gb-pop" style={{ left: Math.max(0, popup.x), right: 'auto', top: popup.y }} role="dialog" aria-label="Glossar" onMouseDown={(e) => e.preventDefault()}>
          <GlossarAngabe e={eintrag} sprache={p.sprache} />
          {p.bearbeitbar && <button type="button" className="btn g klein" onClick={() => entfernen(popup)}>Entfernen</button>}
        </div>
      )}
      {p.fenster && ort && <div className="gb-pop kt-fenster" style={{ left: ort.x, right: 'auto', top: ort.y }}>{p.fenster}</div>}
      {p.waehler && p.bearbeitbar && <Waehler g={g} sprache={p.sprache} onWahl={einfuegen} onZu={() => { p.api.waehlerOeffnen(null); editor?.commands.focus() }} />}
    </div>
  )
})

function GlossarAngabe({ e, sprache }: { e: GlossarEintrag; sprache: string }) {
  return (
    <>
      <b className={e.kursiv ? 'kursiv' : undefined}>{begriffIn(e, sprache)}</b>
      <dl className="gb-sprachen">
        {SPRACHEN.filter((s) => s !== sprache).map((s) => (
          <div key={s}><dt>{s.toUpperCase()}</dt><dd lang={s} dir={s === 'ar' ? 'rtl' : undefined} className={e.begriffe[s] ? undefined : 'mut'}>{begriffIn(e, s)}</dd></div>
        ))}
      </dl>
      <p className="mut">{e.kursiv ? 'Bei der ersten Nennung kursiv.' : 'Nicht kursiv.'}{e.varianten.length > 0 && ` Varianten: ${e.varianten.join(', ')}`}</p>
      {e.notiz && <p>{e.notiz}</p>}
    </>
  )
}

function Waehler({ g, sprache, onWahl, onZu }: { g: Glossar; sprache: string; onWahl: (e: GlossarEintrag) => void; onZu: () => void }) {
  const [q, setQ] = useState('')
  const [aktiv, setAktiv] = useState(0)
  const treffer = useMemo(() => g.suche(q).slice(0, 12), [g, q])
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const zu = (e: MouseEvent) => { if (!ref.current?.contains(e.target as globalThis.Node) && !(e.target as HTMLElement).closest('.abs-plus, .fmt-begriff')) onZu() }
    document.addEventListener('mousedown', zu)
    return () => document.removeEventListener('mousedown', zu)
  }, [onZu])
  return (
    <div className="gb-pop gb-waehler" ref={ref} role="dialog" aria-label="Fachbegriff einfügen">
      <input autoFocus value={q} placeholder="Begriff suchen …" aria-label="Begriff suchen"
        onChange={(e) => { setQ(e.target.value); setAktiv(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAktiv((a) => Math.min(a + 1, treffer.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAktiv((a) => Math.max(a - 1, 0)) }
          else if (e.key === 'Enter') { e.preventDefault(); if (treffer[aktiv]) onWahl(treffer[aktiv]) }
          else if (e.key === 'Escape') { e.preventDefault(); onZu() }
        }} />
      <ul role="listbox">
        {treffer.map((e, i) => (
          <li key={e.id} role="option" aria-selected={i === aktiv}>
            <button type="button" onMouseEnter={() => setAktiv(i)} onClick={() => onWahl(e)}>
              <span className={e.kursiv ? 'kursiv' : undefined} lang={sprache} dir={sprache === 'ar' ? 'rtl' : undefined}>{begriffIn(e, sprache)}</span>
              {sprache !== 'en' && begriffIn(e, 'en') !== begriffIn(e, sprache) && <small>{begriffIn(e, 'en')}</small>}
            </button>
          </li>
        ))}
        {!treffer.length && <li className="mut">Kein Begriff gefunden</li>}
      </ul>
    </div>
  )
}
