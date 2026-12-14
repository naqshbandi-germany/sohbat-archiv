'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { anmeldungNoetig, einladungErstellen } from '@/lib/auth'
import { SPRACHEN } from '@/lib/i18n'
import { mailAktiv, mailEinladung } from '@/lib/mail'
import { OHNE_ORIGINAL, STUFEN, kannOriginal, kannZielsprache, kenntnisseLesen, type Kenntnisse, type Stufe } from '@/lib/rollen'
import type { BenutzerMeldung } from '../benutzer/aktionen'

/** Nur die Chefredaktion einer Sprache; Admins verwalten alle unter „Benutzer“. */
async function chefNoetig() {
  const ich = await anmeldungNoetig()
  if (ich.rolle !== 'REDAKTEUR' || !ich.chefSprachen.length) redirect('/redaktion')
  return ich
}

const Basis = z.object({
  name: z.string().trim().min(2, 'Bitte einen Namen angeben.'),
  email: z.string().trim().toLowerCase().email('Bitte eine gültige E-Mail-Adresse angeben.'),
})

const name = (l: string) => l.toUpperCase()

/**
 * Lädt eine Person als Übersetzer/in in die eigenen Sprachteams ein. Ist die Adresse schon eingetragen
 * (Redaktion), kommt die Person zusätzlich ins Team, sofern ihre eigenen Sprachkenntnisse passen.
 */
export async function teamEinladen(_: BenutzerMeldung, form: FormData): Promise<BenutzerMeldung> {
  const ich = await chefNoetig()
  const kenntnisse: Kenntnisse = {}
  for (const l of SPRACHEN) {
    const k = String(form.get(`kenntnis_${l}`) ?? '')
    if (STUFEN.includes(k as Stufe)) kenntnisse[l] = k as Stufe
  }
  const sprachen = ich.chefSprachen.filter((l) => form.get(`team_${l}`) === 'on')
  const werte = { name: String(form.get('name') ?? ''), email: String(form.get('email') ?? ''), rolle: 'REDAKTEUR', kenntnisse, team: Object.fromEntries(sprachen.map((l) => [l, 'MITGLIED'])) }
  const fehler = (text: string) => ({ fehler: text, werte, nr: Date.now() })
  const d = Basis.safeParse(werte)
  if (!d.success) return fehler(d.error.issues[0].message)
  if (!sprachen.length) return fehler('Bitte mindestens eine Sprache wählen, für deren Team du einlädst.')

  const da = await prisma.benutzer.findUnique({ where: { email: d.data.email } })
  if (da) {
    if (da.geloescht || da.rolle !== 'REDAKTEUR') return fehler('Diese E-Mail-Adresse gehört zu einem Admin-Konto oder ist gesperrt. Bitte wende dich an einen Admin.')
    const k = kenntnisseLesen(da.kenntnisse)
    const nicht = sprachen.filter((l) => !kannZielsprache(k, l))
    if (nicht.length || !kannOriginal(k)) {
      return fehler(`${da.name} ist schon eingetragen, aber laut eigenem Profil passen die Sprachkenntnisse nicht (${nicht.length ? `${nicht.map(name).join(', ')}: Muttersprache oder fließend nötig` : OHNE_ORIGINAL}). Bitte die Person, ihr Profil zu ergänzen.`)
    }
    const neu = sprachen.filter((l) => !da.sprachen.includes(l))
    if (!neu.length) return fehler(`${da.name} ist schon in deinem Team.`)
    await prisma.benutzer.update({ where: { id: da.id }, data: { sprachen: [...da.sprachen, ...neu] } })
    revalidatePath('/redaktion', 'layout')
    return { ok: `${da.name} ist jetzt im Team ${neu.map(name).join(', ')}.`, nr: Date.now() }
  }

  const nicht = sprachen.filter((l) => !kannZielsprache(kenntnisse, l))
  if (nicht.length) return fehler(`Für das Team ${nicht.map(name).join(', ')} braucht es Muttersprache oder fließende Kenntnisse in dieser Sprache. Bitte eintragen, was du über die Person weißt; sie kann es später im Profil ändern.`)
  if (!kannOriginal(kenntnisse)) return fehler(OHNE_ORIGINAL)
  const b = await prisma.benutzer.create({ data: { ...d.data, rolle: 'REDAKTEUR', kenntnisse, sprachen, chefSprachen: [] } })
  const link = await einladungErstellen(b.id)
  revalidatePath('/redaktion', 'layout')
  const gemailt = mailAktiv() && (await mailEinladung(b, link, ich.name))
  return { link, fuer: b.name, gemailt, nr: Date.now() }
}

/** Neuer Einladungslink, nur solange die Person noch kein Passwort hat (sonst könnte man ihr Konto übernehmen). */
export async function teamLinkNeu(_: BenutzerMeldung, form: FormData): Promise<BenutzerMeldung> {
  const ich = await chefNoetig()
  const b = await prisma.benutzer.findUnique({ where: { id: String(form.get('id')) } })
  if (!b || b.geloescht || b.rolle !== 'REDAKTEUR' || b.id === ich.id || !b.sprachen.some((l) => ich.chefSprachen.includes(l))) return { fehler: 'Nicht erlaubt.' }
  if (b.passwortHash) return { fehler: `${b.name} hat sich schon angemeldet. Ein neues Passwort setzt ein Admin.` }
  const link = await einladungErstellen(b.id)
  const gemailt = mailAktiv() && (await mailEinladung(b, link, ich.name))
  return { link, fuer: b.name, gemailt }
}

/** Nimmt eine Person aus dem Team einer eigenen Sprache; das Konto bleibt. Offene Zuteilungen dieser Sprache werden aufgehoben. */
export async function ausTeamNehmen(form: FormData) {
  const ich = await chefNoetig()
  const id = String(form.get('id')), sprache = String(form.get('sprache'))
  const b = await prisma.benutzer.findUnique({ where: { id } })
  if (!b || b.id === ich.id || !ich.chefSprachen.includes(sprache) || !b.sprachen.includes(sprache) || b.chefSprachen.includes(sprache)) return
  await prisma.benutzer.update({ where: { id }, data: { sprachen: b.sprachen.filter((l) => l !== sprache) } })
  await prisma.fassung.updateMany({ where: { zugeteiltAnId: id, sprache, status: { not: 'FREIGEGEBEN' } }, data: { zugeteiltAnId: null } })
  revalidatePath('/redaktion', 'layout')
}
