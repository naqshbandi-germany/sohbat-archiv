// Zeigt, was der Import aus einer Word-Datei liest: npx tsx --conditions=react-server skripte/word-lesen.ts datei.docx
import { readFileSync } from 'node:fs'
import { wordLesen } from '../src/lib/word'
wordLesen(readFileSync(process.argv[2])).then((r) => {
  console.log('Titel:', r.titel, '| Absätze:', r.absaetze.length, '| Eigenschaften:', Object.keys(r.eigenschaften).join(','))
  console.log('Absatz 1:', r.absaetze[0].slice(0, 90))
  for (const k of r.kommentare) console.log(`Kommentar [${k.autor}] erledigt=${k.erledigt} antwort=${k.antwort} absatz=${k.absatz} zitat="${(k.zitat ?? '').slice(0, 40)}" text="${k.text}"`)
})
