'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { adminNoetig, anmeldungNoetig, einladungErstellen } from '@/lib/auth'
import { SPRACHEN } from '@/lib/i18n'
import { mailAktiv, mailEinladung } from '@/lib/mail'
import { OHNE_ORIGINAL, STUFEN, darfVerwalten, kannOriginal, kannZielsprache, type Kenntnisse, type Stufe } from '@/lib/rollen'

export type Werte = { name: string; email: string; rolle: string; kenntnisse: Kenntnisse; team: Record<string, string> }
export type BenutzerMeldung = { fehler?: string; ok?: string; link?: string; fuer?: string; gemailt?: boolean; werte?: Werte; nr?: number } | undefined

const Rolle = z.enum(['SUPERADMIN', 'ADMIN', 'REDAKTEUR'])
const Basis = z.object({
  name: z.string().trim().min(2, 'Bitte einen Namen angeben.'),
  email: z.string().trim().toLowerCase().email('Bitte eine gültige E-Mail-Adresse angeben.'),
})

/** Liest Rolle, Sprachkenntnisse und Teams aus dem Formular (Felder kenntnis_xx, team_xx). */
function lesen(form: FormData): Werte {
  const kenntnisse: Kenntnisse = {}, team: Record<string, string> = {}
  for (const l of SPRACHEN) {
    const k = String(form.get(`kenntnis_${l}`) ?? '')
    if (STUFEN.includes(k as Stufe)) kenntnisse[l] = k as Stufe
    const t = String(form.get(`team_${l}`) ?? '')
    if (t === 'MITGLIED' || t === 'CHEF') team[l] = t
  }
  return { name: String(form.get('name') ?? ''), email: String(form.get('email') ?? ''), rolle: String(form.get('rolle') ?? 'REDAKTEUR'), kenntnisse, team }
}

/** Prüft Teams gegen Sprachkenntnisse; gibt Fehlertext oder Daten für die Datenbank zurück. */
function teamDaten(w: Werte, rolle: z.infer<typeof Rolle>) {
  if (rolle !== 'REDAKTEUR') return { sprachen: [], chefSprachen: [] }
  const sprachen = Object.keys(w.team)
  if (!sprachen.length) return { sprachen: [], chefSprachen: [] } // Team kann später zugeordnet werden, wenn die Kenntnisse eingetragen sind
  const ungeeignet = sprachen.filter((l) => !kannZielsprache(w.kenntnisse, l))
  if (ungeeignet.length) return `Für das Team ${ungeeignet.map((l) => l.toUpperCase()).join(', ')} braucht es Muttersprache oder fließende Kenntnisse in dieser Sprache.`
  if (!kannOriginal(w.kenntnisse)) return OHNE_ORIGINAL
  return { sprachen, chefSprachen: sprachen.filter((l) => w.team[l] === 'CHEF') }
}

export async function benutzerAnlegen(_: BenutzerMeldung, form: FormData): Promise<BenutzerMeldung> {
  const ich = await adminNoetig()
  const werte = lesen(form)
  const fehler = (text: string) => ({ fehler: text, werte, nr: Date.now() })
  const d = Basis.safeParse(werte)
  const r = Rolle.safeParse(werte.rolle)
  if (!d.success) return fehler(d.error.issues[0].message)
  if (!r.success || !darfVerwalten(ich, { rolle: r.data })) return fehler('Diese Rolle darfst du nicht vergeben.')
  const t = teamDaten(werte, r.data)
  if (typeof t === 'string') return fehler(t)
  if (await prisma.benutzer.findUnique({ where: { email: d.data.email } })) return fehler('Diese E-Mail-Adresse ist schon eingetragen.')
  const b = await prisma.benutzer.create({ data: { ...d.data, rolle: r.data, kenntnisse: werte.kenntnisse, ...t } })
  const link = await einladungErstellen(b.id)
  revalidatePath('/redaktion/benutzer')
  const gemailt = mailAktiv() && (await mailEinladung(b, link, ich.name))
  return { link, fuer: b.name, gemailt, nr: Date.now() }
}

export async function benutzerAendern(_: BenutzerMeldung, form: FormData): Promise<BenutzerMeldung> {
  const ich = await adminNoetig()
  const id = String(form.get('id'))
  const alt = await prisma.benutzer.findUnique({ where: { id } })
  if (!alt || alt.geloescht) return { fehler: 'Unbekannt.' }
  const werte = { ...lesen(form), name: alt.name, email: alt.email }
  const fehler = (text: string) => ({ fehler: text, werte, nr: Date.now() })
  const r = Rolle.safeParse(id === ich.id ? alt.rolle : werte.rolle)
  if (!r.success || !darfVerwalten(ich, alt) || !darfVerwalten(ich, { rolle: r.data })) return fehler('Diese Person darfst du nicht ändern.')
  const t = teamDaten(werte, r.data)
  if (typeof t === 'string') return fehler(t)
  // sich selbst nicht aussperren
  const aktiv = id === ich.id ? true : form.get('aktiv') === 'on'
  await prisma.benutzer.update({ where: { id }, data: { rolle: r.data, kenntnisse: werte.kenntnisse, aktiv, ...t } })
  if (!aktiv) await prisma.sitzung.deleteMany({ where: { benutzerId: id } })
  // Zuteilungen in Sprachen, aus deren Team die Person ausgeschieden ist, aufheben
  if (r.data === 'REDAKTEUR') await prisma.fassung.updateMany({ where: { zugeteiltAnId: id, sprache: { notIn: t.sprachen } }, data: { zugeteiltAnId: null } })
  if (!aktiv) await prisma.fassung.updateMany({ where: { zugeteiltAnId: id, status: { not: 'FREIGEGEBEN' } }, data: { zugeteiltAnId: null } })
  revalidatePath('/redaktion', 'layout')
  return { ok: `${alt.name}: gespeichert.`, nr: Date.now() }
}

export async function einladungErneuern(_: BenutzerMeldung, form: FormData): Promise<BenutzerMeldung> {
  const ich = await adminNoetig()
  const b = await prisma.benutzer.findUnique({ where: { id: String(form.get('id')) } })
  if (!b || b.geloescht || !darfVerwalten(ich, b)) return { fehler: 'Nicht erlaubt.' }
  const link = await einladungErstellen(b.id)
  const gemailt = mailAktiv() && (await mailEinladung(b, link, ich.name))
  return { link, fuer: b.name, gemailt }
}

/**
 * Löscht eine Person. Hat sie schon mitgearbeitet, bleiben Name und Beiträge im Verlauf erhalten;
 * Zugang, E-Mail-Adresse, Teams und Sprachkenntnisse werden entfernt.
 */
export async function benutzerLoeschen(form: FormData) {
  const ich = await adminNoetig()
  const id = String(form.get('id'))
  const b = await prisma.benutzer.findUnique({ where: { id }, include: { _count: { select: { versionen: true, kommentare: true, freigaben: true } } } })
  if (!b || id === ich.id || !darfVerwalten(ich, b)) return
  await prisma.fassung.updateMany({ where: { zugeteiltAnId: id }, data: { zugeteiltAnId: null } })
  await prisma.sitzung.deleteMany({ where: { benutzerId: id } })
  if (b._count.versionen + b._count.kommentare + b._count.freigaben === 0) await prisma.benutzer.delete({ where: { id } })
  else await prisma.benutzer.update({
    where: { id },
    data: { geloescht: true, aktiv: false, email: `geloescht-${id}@invalid`, passwortHash: null, einladungHash: null, einladungBis: null, sprachen: [], chefSprachen: [], kenntnisse: {} },
  })
  revalidatePath('/redaktion', 'layout')
}

/** Eigene Sprachkenntnisse im Profil. */
export async function kenntnisseSpeichern(_: BenutzerMeldung, form: FormData): Promise<BenutzerMeldung> {
  const ich = await anmeldungNoetig()
  const w = lesen(form)
  const fehlend = ich.sprachen.filter((l) => !kannZielsprache(w.kenntnisse, l))
  if (ich.rolle === 'REDAKTEUR' && fehlend.length) {
    return { fehler: `Für dein Team ${fehlend.map((l) => l.toUpperCase()).join(', ')} braucht es Muttersprache oder fließend. Bitte sprich mit einem Admin, wenn das nicht stimmt.`, nr: Date.now() }
  }
  if (ich.rolle === 'REDAKTEUR' && ich.sprachen.length && !kannOriginal(w.kenntnisse)) return { fehler: OHNE_ORIGINAL, nr: Date.now() }
  await prisma.benutzer.update({ where: { id: ich.id }, data: { kenntnisse: w.kenntnisse } })
  revalidatePath('/redaktion', 'layout')
  return { ok: 'Gespeichert.', nr: Date.now() }
}

export async function benachrichtigungenSetzen(an: boolean) {
  const ich = await anmeldungNoetig()
  await prisma.benutzer.update({ where: { id: ich.id }, data: { benachrichtigungen: an } })
  revalidatePath('/redaktion/profil')
}
