'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { abmelden, passwortHash, passwortPruefen, sha256, sitzungAnlegen } from '@/lib/auth'

export type Meldung = { fehler?: string; werte?: Record<string, string>; nr?: number } | undefined

export async function anmeldenAktion(_: Meldung, form: FormData): Promise<Meldung> {
  const email = String(form.get('email') ?? '').trim().toLowerCase()
  const pw = String(form.get('passwort') ?? '')
  const b = await prisma.benutzer.findUnique({ where: { email } })
  // gleiche Meldung für unbekannte Adresse und falsches Passwort
  if (!b || !b.aktiv || !b.passwortHash || !(await passwortPruefen(pw, b.passwortHash))) {
    return { fehler: 'E-Mail-Adresse oder Passwort stimmt nicht.', werte: { email }, nr: Date.now() }
  }
  await sitzungAnlegen(b.id)
  redirect('/redaktion')
}

export async function abmeldenAktion() {
  await abmelden()
  redirect('/redaktion/anmelden')
}

const Passwort = z.object({
  token: z.string().min(10),
  passwort: z.string().min(10, 'Das Passwort muss mindestens 10 Zeichen lang sein.'),
  wiederholung: z.string(),
}).refine((d) => d.passwort === d.wiederholung, { message: 'Die beiden Passwörter stimmen nicht überein.' })

export async function passwortSetzenAktion(_: Meldung, form: FormData): Promise<Meldung> {
  const d = Passwort.safeParse(Object.fromEntries(form))
  if (!d.success) return { fehler: d.error.issues[0].message }
  const b = await prisma.benutzer.findUnique({ where: { einladungHash: sha256(d.data.token) } })
  if (!b || !b.einladungBis || b.einladungBis < new Date() || !b.aktiv) {
    return { fehler: 'Dieser Link ist abgelaufen. Bitte beim Admin einen neuen anfordern.' }
  }
  await prisma.benutzer.update({
    where: { id: b.id },
    data: { passwortHash: await passwortHash(d.data.passwort), einladungHash: null, einladungBis: null },
  })
  // alle alten Sitzungen beenden, dann neu anmelden
  await prisma.sitzung.deleteMany({ where: { benutzerId: b.id } })
  await sitzungAnlegen(b.id)
  redirect('/redaktion/profil?willkommen=1')
}
