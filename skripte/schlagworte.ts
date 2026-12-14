/**
 * Übernimmt die Schlagwort-Liste (schlagworte.json) in die Datenbank und berechnet die Vorschläge neu.
 * Im Admin geänderte Namen werden nicht überschrieben; neue Schlagworte kommen dazu.
 *   npm run schlagworte
 */
import { readFileSync } from 'node:fs'
import { prisma } from '../src/lib/prisma'
import { alleVorschlaegeBerechnen } from '../src/lib/schlagwort-vorschlag'

type Eintrag = { slug: string; de: string; en: string; tr: string; fr: string; it: string; es: string; ar: string; begriffe: string[] }

async function main() {
  const liste: Eintrag[] = JSON.parse(readFileSync(new URL('./schlagworte.json', import.meta.url), 'utf-8'))
  for (const { begriffe, ...namen } of liste) {
    await prisma.schlagwort.upsert({ where: { slug: namen.slug }, create: { ...namen, synonyme: begriffe }, update: {} })
    // neue Sprachen nachtragen, ohne im Admin geänderte Namen zu überschreiben
    await prisma.schlagwort.updateMany({ where: { slug: namen.slug, es: '' }, data: { es: namen.es } })
    await prisma.schlagwort.updateMany({ where: { slug: namen.slug, ar: '' }, data: { ar: namen.ar } })
  }
  console.log(`${liste.length} Schlagworte in der Liste`)
  const r = await alleVorschlaegeBerechnen()
  console.log(`${r.vorschlaege} Vorschläge für ${r.sohbats} Sohbats`)
}

main().finally(() => prisma.$disconnect())
