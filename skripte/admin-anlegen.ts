/**
 * Legt den ersten Admin an (oder erneuert seinen Einladungslink) und gibt den Link zum Passwortsetzen aus.
 *   npm run admin -- "<E-Mail>" "<Name>" [Basis-URL]
 */
import { createHash, randomBytes } from 'node:crypto'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  const [email, name, basis = 'http://localhost:3100'] = process.argv.slice(2)
  if (!email || !name) throw new Error('Aufruf: npm run admin -- "<E-Mail>" "<Name>" [Basis-URL]')
  const token = randomBytes(32).toString('base64url')
  const daten = { einladungHash: createHash('sha256').update(token).digest('hex'), einladungBis: new Date(Date.now() + 7 * 86400_000) }
  await prisma.benutzer.upsert({
    where: { email: email.toLowerCase() },
    create: { email: email.toLowerCase(), name, rolle: 'SUPERADMIN', sprachen: [], ...daten },
    update: { rolle: 'SUPERADMIN', aktiv: true, geloescht: false, ...daten },
  })
  console.log(`Einladungslink (7 Tage gültig):\n${basis}/redaktion/einladung/${token}`)
}

main().finally(() => prisma.$disconnect())
