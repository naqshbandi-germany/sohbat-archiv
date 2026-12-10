import type { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'

// Öffentlich nur PDFs freigegebener Fassungen; Word- und SRT-Dateien sind Sicherung bzw. für die Redaktion
export async function GET(_req: NextRequest, ctx: RouteContext<'/datei/[id]'>) {
  const { id } = await ctx.params
  const d = await prisma.datei.findUnique({ where: { id } })
  if (!d || d.art !== 'PDF') return new Response('Nicht gefunden', { status: 404 })
  if (d.sprache) {
    const f = await prisma.fassung.findUnique({ where: { sohbatNummer_sprache: { sohbatNummer: d.sohbatNummer, sprache: d.sprache } }, select: { status: true } })
    if (f?.status !== 'FREIGEGEBEN') return new Response('Nicht gefunden', { status: 404 })
  }
  const name = d.dateiname.replace(/[^\w.\-äöüÄÖÜß ]/g, '_')
  return new Response(new Uint8Array(d.inhalt), {
    headers: {
      'Content-Type': d.mimeTyp,
      'Content-Length': String(d.groesse),
      'Content-Disposition': `inline; filename="${encodeURIComponent(name)}"; filename*=UTF-8''${encodeURIComponent(d.dateiname)}`,
      // Inhalt einer Datei-ID ändert sich nie
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}
