'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { anmeldungNoetig } from '@/lib/auth'
import { SPRACHEN } from '@/lib/i18n'
import { darfFreigeben, istAdmin } from '@/lib/rollen'
import { automatischZuteilen, teamFuer } from '@/lib/zuteilung'
import { mailZugeteilt } from '@/lib/mail'

/** Chefredaktion oder Admin teilt eine Fassung einer Person aus dem Team zu (leer = niemand). */
export async function zuteilen(form: FormData) {
  const b = await anmeldungNoetig()
  const f = await prisma.fassung.findUnique({ where: { id: String(form.get('fassung')) } })
  if (!f || !darfFreigeben(b, f.sprache)) return
  const an = String(form.get('an') ?? '')
  if (an && !(await teamFuer(f.sprache)).some((k) => k.id === an)) return
  await prisma.fassung.update({ where: { id: f.id }, data: { zugeteiltAnId: an || null } })
  revalidatePath('/redaktion', 'layout')
  if (an && an !== f.zugeteiltAnId) await mailZugeteilt([{ fassungId: f.id, anId: an }], b.id).catch((e) => console.error(e))
}

export async function automatisch(_: string | undefined, form: FormData): Promise<string> {
  const b = await anmeldungNoetig()
  const gewuenscht = String(form.get('sprache') ?? '')
  const sprachen = (istAdmin(b) ? [...SPRACHEN] : b.chefSprachen).filter((l) => !gewuenscht || l === gewuenscht)
  if (!sprachen.length) return 'Nicht erlaubt.'
  const neu = await automatischZuteilen(sprachen)
  revalidatePath('/redaktion', 'layout')
  await mailZugeteilt(neu, b.id).catch((e) => console.error(e))
  const n = neu.length
  return n ? `${n} Fassungen zugeteilt.` : 'Nichts zuzuteilen: Alles ist vergeben, oder im Team passt niemand (Sprachkenntnisse prüfen).'
}
