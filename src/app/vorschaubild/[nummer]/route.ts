import { prisma } from '@/lib/prisma'

/** YouTube-ID aus watch-, youtu.be-, shorts- oder live-Links. */
const youtubeId = (url: string | null) => url?.match(/(?:v=|youtu\.be\/|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})/)?.[1] ?? null

/**
 * Vorschaubild des YouTube-Videos, über den eigenen Server ausgeliefert:
 * Leserinnen und Leser laden so nichts direkt von Google. Vercel speichert das Bild zwischen.
 */
export async function GET(_: Request, ctx: RouteContext<'/vorschaubild/[nummer]'>) {
  const { nummer } = await ctx.params
  const s = await prisma.sohbat.findUnique({ where: { nummer }, select: { youtubeUrl: true } })
  const id = youtubeId(s?.youtubeUrl ?? null)
  if (!id) return new Response('Kein Video', { status: 404 })
  for (const groesse of ['maxresdefault', 'sddefault', 'hqdefault']) {
    const r = await fetch(`https://i.ytimg.com/vi/${id}/${groesse}.jpg`).catch(() => null)
    if (r?.ok) {
      return new Response(r.body, {
        headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400' },
      })
    }
  }
  return new Response('Kein Vorschaubild', { status: 404 })
}
