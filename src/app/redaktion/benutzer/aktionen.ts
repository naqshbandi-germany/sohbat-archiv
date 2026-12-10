'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { adminNoetig, einladungErstellen } from '@/lib/auth'
import { SPRACHEN } from '@/lib/i18n'

type Werte = { name: string; email: string; rolle: string; sprachen: string[] }
export type BenutzerMeldung = { fehler?: string; link?: string; fuer?: string; werte?: Werte; nr?: number } | undefined

const Neu = z.object({
  name: z.string().trim().min(2, 'Bitte einen Namen angeben.'),
  email: z.string().trim().toLowerCase().email('Bitte eine gültige E-Mail-Adresse angeben.'),
  rolle: z.enum(['ADMIN', 'REDAKTEUR']),
  sprachen: z.array(z.enum(SPRACHEN)),
})

export async function benutzerAnlegen(_: BenutzerMeldung, form: FormData): Promise<BenutzerMeldung> {
  await adminNoetig()
  const werte = { name: String(form.get('name') ?? ''), email: String(form.get('email') ?? ''), rolle: String(form.get('rolle') ?? 'REDAKTEUR'), sprachen: form.getAll('sprachen').map(String) }
  // bei Fehlern die Eingaben zurückgeben, damit das Formular sie wieder zeigt
  const fehler = (text: string) => ({ fehler: text, werte, nr: Date.now() })
  const d = Neu.safeParse(werte)
  if (!d.success) return fehler(d.error.issues[0].message)
  if (d.data.rolle === 'REDAKTEUR' && d.data.sprachen.length === 0) return fehler('Bitte mindestens eine Sprache auswählen.')
  if (await prisma.benutzer.findUnique({ where: { email: d.data.email } })) return fehler('Diese E-Mail-Adresse ist schon eingetragen.')
  const b = await prisma.benutzer.create({ data: d.data })
  const link = await einladungErstellen(b.id)
  revalidatePath('/redaktion/benutzer')
  return { link, fuer: b.name, nr: Date.now() }
}

export async function einladungErneuern(_: BenutzerMeldung, form: FormData): Promise<BenutzerMeldung> {
  await adminNoetig()
  const id = String(form.get('id'))
  const b = await prisma.benutzer.findUnique({ where: { id } })
  if (!b) return { fehler: 'Unbekannt.' }
  return { link: await einladungErstellen(id), fuer: b.name }
}

export async function benutzerAendern(form: FormData) {
  const ich = await adminNoetig()
  const id = String(form.get('id'))
  const sprachen = form.getAll('sprachen').map(String).filter((s) => (SPRACHEN as readonly string[]).includes(s))
  const rolle = form.get('rolle') === 'ADMIN' ? 'ADMIN' : 'REDAKTEUR'
  const aktiv = form.get('aktiv') === 'on'
  // sich selbst nicht aussperren
  if (id === ich.id && (rolle !== 'ADMIN' || !aktiv)) return
  await prisma.benutzer.update({ where: { id }, data: { sprachen, rolle, aktiv } })
  if (!aktiv) await prisma.sitzung.deleteMany({ where: { benutzerId: id } })
  revalidatePath('/redaktion/benutzer')
}
