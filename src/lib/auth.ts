import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import bcrypt from 'bcryptjs'
import type { Benutzer } from '@prisma/client'
import { prisma } from './prisma'

const COOKIE = 'sa_sitzung'
const DAUER_TAGE = 30

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const neuesToken = () => randomBytes(32).toString('base64url')

export const passwortHash = (pw: string) => bcrypt.hash(pw, 12)
export const passwortPruefen = (pw: string, hash: string) => bcrypt.compare(pw, hash)

export type Angemeldet = Pick<Benutzer, 'id' | 'email' | 'name' | 'rolle' | 'sprachen'>

export async function sitzungAnlegen(benutzerId: string) {
  const token = neuesToken()
  const ablauf = new Date(Date.now() + DAUER_TAGE * 86400_000)
  await prisma.sitzung.create({ data: { tokenHash: sha256(token), benutzerId, ablauf } })
  await prisma.benutzer.update({ where: { id: benutzerId }, data: { letzteAnmeldung: new Date() } })
  const c = await cookies()
  c.set(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', expires: ablauf })
}

export async function abmelden() {
  const c = await cookies()
  const token = c.get(COOKIE)?.value
  if (token) await prisma.sitzung.deleteMany({ where: { tokenHash: sha256(token) } })
  c.delete(COOKIE)
}

/** Angemeldete Person oder null. */
export async function aktuellerBenutzer(): Promise<Angemeldet | null> {
  const token = (await cookies()).get(COOKIE)?.value
  if (!token) return null
  const s = await prisma.sitzung.findUnique({
    where: { tokenHash: sha256(token) },
    include: { benutzer: { select: { id: true, email: true, name: true, rolle: true, sprachen: true, aktiv: true } } },
  })
  if (!s || s.ablauf < new Date() || !s.benutzer.aktiv) return null
  const { aktiv: _, ...b } = s.benutzer
  return b
}

export async function anmeldungNoetig(): Promise<Angemeldet> {
  const b = await aktuellerBenutzer()
  if (!b) redirect('/redaktion/anmelden')
  return b
}

export async function adminNoetig(): Promise<Angemeldet> {
  const b = await anmeldungNoetig()
  if (b.rolle !== 'ADMIN') redirect('/redaktion')
  return b
}

/** Darf die Person diese Sprachfassung bearbeiten und freigeben? */
export const darfSprache = (b: Angemeldet, sprache: string) => b.rolle === 'ADMIN' || b.sprachen.includes(sprache)

/** Neuer Einladungslink (7 Tage gültig); gibt den Pfad zurück, das Token selbst wird nicht gespeichert. */
export async function einladungErstellen(benutzerId: string) {
  const token = neuesToken()
  await prisma.benutzer.update({
    where: { id: benutzerId },
    data: { einladungHash: sha256(token), einladungBis: new Date(Date.now() + 7 * 86400_000) },
  })
  return `/redaktion/einladung/${token}`
}
