import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'

/**
 * Zugang zur Upload-Schnittstelle für den Sohbat-Skill: Kopfzeile „Authorization: Bearer <Schlüssel>“.
 * Der Schlüssel steht in UPLOAD_SCHLUESSEL (geheim). Ohne die Variable ist die Schnittstelle abgeschaltet.
 */
export function uploadPruefen(req: Request): Response | null {
  const soll = process.env.UPLOAD_SCHLUESSEL?.trim()
  if (!soll || soll.length < 32) return Response.json({ fehler: 'Upload ist nicht eingerichtet (UPLOAD_SCHLUESSEL fehlt).' }, { status: 503 })
  const ist = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? ''
  const h = (s: string) => createHash('sha256').update(s).digest()
  if (!timingSafeEqual(h(ist), h(soll))) return Response.json({ fehler: 'Falscher Upload-Schlüssel.' }, { status: 401 })
  return null
}

export const NUMMER = /^\d{6}$/
export const SPRACHE = /^(de|en|tr|fr|it|es|ar)$/
