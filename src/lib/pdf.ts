import 'server-only'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { prisma } from './prisma'
import { TEXTE, istSprache, richtung, type Sprache } from './i18n'
import { istQuelle } from '@/components/sohbat-text'

/*
 * PDF einer Fassung in der Gestaltung der Word-Vorlage „sohbats-herberge-template.dotx“:
 * A5, Seitenhintergründe der Vorlage (Titelseite und Folgeseiten), Titel in Cinzel (grün),
 * Kopfzeilen und Text in Crimson Text, Seitenzahl „- 2 -“ ab Seite 2.
 * Chromium setzt den Text (Silbentrennung, Arabisch von rechts nach links), pdf-lib legt die
 * Hintergründe darunter und setzt die Seitenzahlen.
 */

const VORLAGE = path.join(process.cwd(), 'vorlage')
const datei = (n: string) => readFileSync(path.join(VORLAGE, n))

const ROT = { de: 'Deutsche Übersetzung', en: 'English translation', tr: 'Türkçe çeviri', fr: 'Traduction française', it: 'Traduzione italiana', es: 'Traducción al español', ar: 'ترجمة عربية' } as const

const ART = /übersetzung|translation|traduction|traduzione|çeviri|traducción|ترجمة|transkription|transcription/i

/** Merkmal des Textstands, aus dem ein PDF erzeugt wurde (veraltet, sobald Titel oder Text sich ändern). */
export function pdfMerkmal(titel: string, text: string) {
  return createHash('sha256').update(`${titel}\n${text}`).digest('hex').slice(0, 32)
}

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function inline(s: string) {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<![\p{L}\p{N}])_([^_]+)_(?![\p{L}\p{N}])/gu, '<em>$1</em>')
    .replace(/([\uFDF0-\uFDFF])/g, '<span class="segen">$1</span>')
}

function textHtml(text: string) {
  const bloecke = text.split(/\n+/).map((z) => z.trimEnd()).filter((z) => z.trim())
  const teile: string[] = []
  bloecke.forEach((z, i) => {
    if (/^#{1,3}\s/.test(z)) return teile.push(`<h2>${inline(z.replace(/^#+\s*/, ''))}</h2>`)
    if (z.startsWith('>')) {
      if (i > 0 && bloecke[i - 1].startsWith('>') && istQuelle(z) && !istQuelle(bloecke[i - 1])) return
      const q = bloecke[i + 1]
      const quelle = q?.startsWith('>') && istQuelle(q) && !istQuelle(z) ? q : null
      return teile.push(`<blockquote>${inline(z.replace(/^>\s?/, ''))}${quelle ? `<br><span class="quelle">${inline(quelle.replace(/^>\s?/, ''))}</span>` : ''}</blockquote>`)
    }
    teile.push(`<p>${inline(z)}</p>`)
  })
  return teile.join('\n')
}

function datumOhneTag(d: Date, l: Sprache) {
  const tag = d.getUTCDate(), m = TEXTE[l].monate[d.getUTCMonth()], j = d.getUTCFullYear()
  if (l === 'de') return `${tag}. ${m} ${j}`
  if (l === 'en') return `${tag} ${m} ${j}`
  if (l === 'es') return `${tag} de ${m} de ${j}`
  return `${tag} ${m} ${j}`
}

const schrift = (name: string, n: string, extra = '') =>
  `@font-face{font-family:'${name}';src:url(data:font/ttf;base64,${datei(`schriften/${n}`).toString('base64')}) format('truetype');${extra}}`

type Kopf = { titel: string; sprecher: string; zeile2: string; zeile3: string | null }

function seitenHtml(l: Sprache, k: Kopf, text: string) {
  const rtl = richtung(l) === 'rtl'
  const grund = rtl ? `'Noto Naskh Arabic','Crimson Text'` : `'Crimson Text','Noto Naskh Arabic'`
  return `<!DOCTYPE html><html lang="${l}" dir="${richtung(l)}"><head><meta charset="utf-8"><style>
${schrift('Crimson Text', 'CrimsonText-Regular.ttf', 'font-weight:400;font-style:normal;')}
${schrift('Crimson Text', 'CrimsonText-Italic.ttf', 'font-weight:400;font-style:italic;')}
${schrift('Crimson Text', 'CrimsonText-Bold.ttf', 'font-weight:700;font-style:normal;')}
${schrift('Crimson Text', 'CrimsonText-BoldItalic.ttf', 'font-weight:700;font-style:italic;')}
${schrift('Cinzel', 'Cinzel[wght].ttf', 'font-weight:400 900;')}
${schrift('Noto Naskh Arabic', 'NotoNaskhArabic[wght].ttf', 'font-weight:400 700;')}
${schrift('Amiri Segen', 'Amiri-Regular.ttf', 'unicode-range:U+FDF0-FDFF;')}
html,body{margin:0;padding:0;background:transparent}
body{font-family:'Amiri Segen',${grund},serif;font-size:13pt;line-height:${rtl ? '19pt' : '16pt'};color:#2A2A2A;hyphens:auto;-webkit-hyphens:auto;orphans:2;widows:2}
.kopf{text-align:center;padding-top:40mm;margin-bottom:16mm}
h1{font-family:${rtl ? `'Noto Naskh Arabic'` : `'Cinzel'`},serif;font-weight:700;font-size:${rtl ? '18pt' : '14pt'};line-height:1.3;color:#538135;margin:0 0 9mm;hyphens:manual}
.k{font-size:12pt;line-height:19pt;color:#9C8C68;margin:0}
.k b{font-weight:700}
p{margin:0 0 16pt}
h2{font-size:13pt;font-weight:700;margin:6pt 0 10pt;break-after:avoid}
blockquote{margin:0 6mm 16pt;font-style:italic;break-inside:avoid}
.quelle{font-style:normal;font-size:11.5pt;color:#6b6b6b}
em{font-style:italic}
.segen{font-family:'Amiri Segen',serif;font-style:normal}
</style></head><body>
<div class="kopf">
<h1>${inline(k.titel)}</h1>
<p class="k"><b>${esc(k.sprecher)}</b></p>
<p class="k">${esc(k.zeile2)}</p>
${k.zeile3 ? `<p class="k">${esc(k.zeile3)}</p>` : ''}
</div>
${textHtml(text)}
</body></html>`
}

function lokalerBrowser() {
  const kandidaten = [
    process.env.CHROMIUM_PFAD,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium', '/usr/bin/google-chrome',
  ]
  return kandidaten.find((k) => k && existsSync(k))
}

async function browserStarten() {
  const puppeteer = (await import('puppeteer-core')).default
  const lokal = process.env.VERCEL ? undefined : lokalerBrowser()
  if (lokal) return puppeteer.launch({ executablePath: lokal, headless: true })
  const chromium = (await import('@sparticuz/chromium')).default
  return puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true })
}

/** Setzt den Text mit Chromium (ohne Hintergrund) und legt die Vorlage darunter. */
export async function pdfBauen(l: Sprache, k: Kopf, text: string, meta: { autor: string }): Promise<Uint8Array> {
  const browser = await browserStarten()
  let roh: Uint8Array
  try {
    const seite = await browser.newPage()
    await seite.setContent(seitenHtml(l, k, text), { waitUntil: 'load' })
    await seite.evaluate(() => document.fonts.ready)
    roh = await seite.pdf({ width: '148mm', height: '210mm', margin: { top: '18mm', bottom: '27mm', left: '15mm', right: '15mm' }, printBackground: false })
  } finally {
    await browser.close()
  }

  const quelle = await PDFDocument.load(roh)
  const aus = await PDFDocument.create()
  aus.registerFontkit(fontkit)
  const [titelBild, seitenBild, zahlSchrift] = await Promise.all([
    aus.embedJpg(datei('titelseite.jpg')),
    aus.embedJpg(datei('seite.jpg')),
    aus.embedFont(datei('schriften/CrimsonText-Regular.ttf'), { subset: true }),
  ])
  const seiten = await aus.embedPdf(quelle, quelle.getPageIndices())
  seiten.forEach((s, i) => {
    const { width: b, height: h } = s
    const p = aus.addPage([b, h])
    p.drawImage(i === 0 ? titelBild : seitenBild, { x: 0, y: 0, width: b, height: h })
    p.drawPage(s, { x: 0, y: 0 })
    if (i > 0) {
      const zahl = `- ${i + 1} -`
      const g = 11
      p.drawText(zahl, { x: (b - zahlSchrift.widthOfTextAtSize(zahl, g)) / 2, y: 37, size: g, font: zahlSchrift, color: rgb(0xbd / 255, 0x9c / 255, 0x55 / 255) })
    }
  })
  aus.setTitle(k.titel.replace(/[*_]/g, ''), { showInWindowTitleBar: true })
  aus.setAuthor(meta.autor)
  aus.setLanguage(l)
  aus.setCreator('Sohbat-Archiv')
  aus.setProducer('Sohbat-Archiv')
  return aus.save()
}

function dateiname(nummer: string, l: string, titel: string) {
  const s = titel.replace(/[*_]/g, '').toLowerCase().normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 60)
  return `sohbat-${nummer}_${l === 'ar' || !s ? l : s}.pdf`
}

/**
 * Erzeugt das PDF einer Fassung, speichert es und ersetzt ein früher hier erzeugtes PDF dieser Sprache.
 * PDFs vom Hochladen (aus dem Sohbat-Skill) bleiben erhalten; angezeigt wird immer das neueste.
 */
export async function pdfErzeugen(fassungId: string) {
  const f = await prisma.fassung.findUnique({ where: { id: fassungId }, include: { sohbat: { include: { sprecher: true, ort: true } } } })
  if (!f || !istSprache(f.sprache)) throw new Error('Fassung nicht gefunden')
  const l = f.sprache
  const s = f.sohbat
  const anlass = s.anlassZusatz || (s.anlass !== 'SONSTIGES' ? TEXTE[l].anlaesse[s.anlass] : '')
  const zeile2 = [anlass, datumOhneTag(s.datum, l), s.ort?.name].filter(Boolean).join(l === 'ar' ? '، ' : ', ')
  const sohbat = l === 'tr' ? 'Sohbet' : l === 'ar' ? 'صحبة' : 'Sohbat'
  // Hinweis aus der Kopfzeile nur, wenn er die Art der Fassung nennt („Türkçe çeviri“, „Transkription des deutschen Teils“)
  const art = f.hinweis?.split('·').map((t) => t.trim()).reverse().find((t) => ART.test(t))
  const zeile3 = art ?? (s.originalsprachen.includes(l) ? null : ROT[l])
  const bytes = await pdfBauen(l, { titel: f.titel, sprecher: `${sohbat} ${s.sprecher.name}`, zeile2, zeile3 }, f.text, { autor: s.sprecher.name })

  const inhalt = Buffer.from(bytes)
  const sha256 = createHash('sha256').update(inhalt).digest('hex')
  const neu = await prisma.datei.create({
    data: { sohbatNummer: s.nummer, sprache: l, art: 'PDF', dateiname: dateiname(s.nummer, l, f.titel), mimeTyp: 'application/pdf', groesse: inhalt.length, sha256, inhalt },
  })
  // ohne @updatedAt: der Bearbeitungsstand im Editor bleibt gültig
  await prisma.$executeRaw`UPDATE "Fassung" SET "pdfDateiId" = ${neu.id}, "pdfMerkmal" = ${pdfMerkmal(f.titel, f.text)} WHERE id = ${f.id}`
  if (f.pdfDateiId && f.pdfDateiId !== neu.id) await prisma.datei.deleteMany({ where: { id: f.pdfDateiId } })
  return { id: neu.id, groesse: inhalt.length }
}
