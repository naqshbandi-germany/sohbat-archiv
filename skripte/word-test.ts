// Prüft, dass Word-Export und -Import verlustfrei sind: npx tsx --conditions=react-server skripte/word-test.ts [ausgabeordner]
import { writeFileSync } from 'node:fs'
import { prisma } from '../src/lib/prisma'
import { absaetzeZusammenfuehren, istKopfzeile, wordErzeugen, wordLesen } from '../src/lib/word'

async function main() {
  const ordner = process.argv[2]
  const fassungen = await prisma.fassung.findMany({ include: { kommentare: true } })
  let fehler = 0, kopfBereinigt = 0
  for (const f of fassungen) {
    const absaetze = f.text.split(/\n+/).map((z) => z.trim()).filter(Boolean)
    const kommentare = [
      ...f.kommentare.map((k) => ({ text: k.text, autor: 'Claude', zitat: k.zitat, absatz: k.absatz })),
      { text: 'Testkommentar am Absatz', autor: 'Test', zitat: null, absatz: Math.min(2, absaetze.length - 1) },
      { text: 'Testkommentar am Zitat', autor: 'Test', zitat: absaetze[0].replace(/[*_>#]/g, '').slice(5, 40).trim(), absatz: null },
    ]
    const buf = await wordErzeugen({ titel: f.titel, angaben: 'Angaben', text: f.text, sprache: f.sprache, fassungId: f.id, stand: f.aktualisiertAm.toISOString(), kommentare })
    if (ordner && f.sohbatNummer === '261204' && f.sprache === 'fr') writeFileSync(`${ordner}/test-261204-fr.docx`, buf)
    const r = await wordLesen(buf)
    // alte Importe haben teils noch Kopfzeilen (Datum, Ort) als ersten Absatz; der Upload lässt sie bewusst weg
    let k = 0
    while (k < absaetze.length - 1 && istKopfzeile(absaetze[k].replace(/[*_]/g, '').trim())) k++
    if (k) kopfBereinigt++
    r.absaetze = absaetzeZusammenfuehren(absaetze, r.absaetze)
    const alt = absaetze.slice(k).join('\n'), neu = r.absaetze.join('\n')
    const ok = alt === neu && r.titel === f.titel && r.kommentare.length === kommentare.length && r.eigenschaften.SohbatFassung === f.id
    if (!ok) {
      fehler++
      const i = absaetze.slice(k).findIndex((a, j) => a !== r.absaetze[j])
      console.log(`${f.sohbatNummer} ${f.sprache}: titel=${r.titel === f.titel} kommentare=${r.kommentare.length}/${kommentare.length} prop=${r.eigenschaften.SohbatFassung === f.id}`)
      if (i >= 0) console.log('  alt:', JSON.stringify(absaetze[k + i]).slice(0, 300), '\n  neu:', JSON.stringify(r.absaetze[i]).slice(0, 300))
    }
  }
  const z = (await wordLesen(await wordErzeugen({ titel: 'T', angaben: 'A', text: 'Eins zwei drei vier', sprache: 'de', fassungId: 'x', stand: 's', kommentare: [{ text: 'K', autor: 'A', zitat: 'zwei drei', absatz: null }] }))).kommentare[0]
  console.log(`Zitat-Test: "${z.zitat}" Absatz ${z.absatz}`)
  console.log(`${fassungen.length - fehler}/${fassungen.length} Fassungen verlustfrei (bei ${kopfBereinigt} alte Kopfzeilen weggelassen)`)
}
main().finally(() => prisma.$disconnect())
