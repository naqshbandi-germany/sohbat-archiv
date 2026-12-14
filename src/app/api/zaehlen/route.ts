import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { SPRACHEN } from '@/lib/i18n'
import { istRoboter, zaehlen } from '@/lib/statistik'

const Ereignis = z.object({
  art: z.enum(['SEITE', 'FEHLT', 'PDF', 'BROWSER']),
  sohbat: z.string().regex(/^(\d{6})?$/).default(''),
  sprache: z.string().regex(/^[a-z]{2,3}$/),
})
const Daten = z.object({ e: z.array(Ereignis).min(1).max(4) })

/** Anonyme Zählung aus dem Browser (navigator.sendBeacon). Antwortet immer leer. */
export async function POST(req: Request) {
  const leer = new Response(null, { status: 204 })
  if (istRoboter(req.headers.get('user-agent'))) return leer
  const d = Daten.safeParse(await req.json().catch(() => null))
  if (!d.success) return leer
  for (const e of d.data.e) {
    // Archivsprachen nur für Seiten und PDFs; Browsersprache darf jede sein
    if (e.art !== 'BROWSER' && !(SPRACHEN as readonly string[]).includes(e.sprache)) continue
    if (e.art === 'BROWSER') { await zaehlen('BROWSER', '', e.sprache); continue }
    if (!e.sohbat || !(await prisma.sohbat.findUnique({ where: { nummer: e.sohbat }, select: { nummer: true } }))) continue
    await zaehlen(e.art, e.sohbat, e.sprache)
  }
  return leer
}
