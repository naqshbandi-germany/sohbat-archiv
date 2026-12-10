// Führt die Datenbank-Migrationen beim Build aus, aber nicht bei Vorschau-Builds von Vercel
// (Branches, Pull Requests): Die teilen sich sonst die echte Datenbank, und noch nicht
// gemergte Migrationen würden schon dort angewendet. Lokal und bei Production-Builds laufen sie.
import { spawnSync } from 'node:child_process'

const env = process.env.VERCEL_ENV
if (env && env !== 'production') {
  console.log(`Vorschau-Build (VERCEL_ENV=${env}): Migrationen werden übersprungen.`)
  process.exit(0)
}
const r = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { stdio: 'inherit', shell: true })
process.exit(r.status ?? 1)
