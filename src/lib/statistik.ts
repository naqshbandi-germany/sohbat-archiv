import 'server-only'
import { prisma } from './prisma'

export const ARTEN = ['SEITE', 'FEHLT', 'PDF', 'BROWSER'] as const
export type Art = (typeof ARTEN)[number]

/** Zählt ein Ereignis für heute (UTC). Nur Summen pro Tag, nichts über die Person. */
export async function zaehlen(art: Art, sohbat: string, sprache: string) {
  await prisma.$executeRaw`
    INSERT INTO "Zaehler" ("tag", "art", "sohbat", "sprache", "anzahl")
    VALUES (CURRENT_DATE, ${art}, ${sohbat}, ${sprache}, 1)
    ON CONFLICT ("tag", "art", "sohbat", "sprache") DO UPDATE SET "anzahl" = "Zaehler"."anzahl" + 1`
}

/** Grobe Erkennung von Suchmaschinen und Vorschau-Robotern; die meisten führen ohnehin kein JavaScript aus. */
export const istRoboter = (ua: string | null) =>
  !ua || /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|headless|lighthouse|python|curl|wget/i.test(ua)
