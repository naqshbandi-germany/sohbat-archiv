'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { Anlass } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { adminNoetig } from '@/lib/auth'
import { SPRACHEN } from '@/lib/i18n'
import { archivGeaendert } from '@/lib/speicher'
import { alleVorschlaegeBerechnen, vorschlaegeBerechnen } from '@/lib/schlagwort-vorschlag'

export type AngabenMeldung = { ok?: string; fehler?: string; nr?: number } | undefined

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function allesNeuLaden(nummer?: string) {
  // Archivliste, Filter und Leseseiten aller Sprachen
  archivGeaendert()
  revalidatePath('/', 'layout')
  if (nummer) revalidatePath(`/redaktion/sohbats/${nummer}`)
}

const Angaben = z.object({
  nummer: z.string().regex(/^\d{6}$/),
  datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Bitte ein gültiges Datum angeben.'),
  anlass: z.nativeEnum(Anlass),
  anlassZusatz: z.string().trim().max(80),
  sprecher: z.string(),
  neuerSprecher: z.string().trim().max(80),
  ort: z.string(),
  neuerOrt: z.string().trim().max(80),
  originalsprachen: z.array(z.enum(SPRACHEN)).min(1, 'Bitte mindestens eine Originalsprache auswählen.'),
  youtube: z.string().trim().refine((v) => !v || /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(v), 'Bitte einen YouTube-Link angeben (https://youtube.com/… oder https://youtu.be/…).'),
  dauer: z.string().trim().regex(/^\d{0,3}$/, 'Dauer bitte in ganzen Minuten.'),
  geprueft: z.boolean(),
})

export async function angabenSpeichern(_: AngabenMeldung, form: FormData): Promise<AngabenMeldung> {
  await adminNoetig()
  const g = (k: string) => String(form.get(k) ?? '')
  const d = Angaben.safeParse({
    nummer: g('nummer'), datum: g('datum'), anlass: g('anlass'), anlassZusatz: g('anlassZusatz'),
    sprecher: g('sprecher'), neuerSprecher: g('neuerSprecher'), ort: g('ort'), neuerOrt: g('neuerOrt'),
    originalsprachen: form.getAll('originalsprachen').map(String), youtube: g('youtube'), dauer: g('dauer'),
    geprueft: form.get('geprueft') === 'on',
  })
  if (!d.success) return { fehler: d.error.issues[0].message, nr: Date.now() }
  const a = d.data

  let sprecherId = a.sprecher
  if (a.sprecher === 'neu') {
    if (!a.neuerSprecher) return { fehler: 'Bitte den Namen des neuen Sprechers angeben.', nr: Date.now() }
    sprecherId = (await prisma.sprecher.upsert({ where: { slug: slug(a.neuerSprecher) }, create: { slug: slug(a.neuerSprecher), name: a.neuerSprecher }, update: {} })).id
  }
  let ortId: string | null = a.ort || null
  if (a.ort === 'neu') {
    if (!a.neuerOrt) return { fehler: 'Bitte den Namen des neuen Ortes angeben.', nr: Date.now() }
    ortId = (await prisma.ort.upsert({ where: { slug: slug(a.neuerOrt) }, create: { slug: slug(a.neuerOrt), name: a.neuerOrt }, update: {} })).id
  }

  await prisma.sohbat.update({
    where: { nummer: a.nummer },
    data: {
      datum: new Date(`${a.datum}T00:00:00Z`),
      anlass: a.anlass,
      anlassZusatz: a.anlassZusatz || null,
      sprecherId,
      ortId,
      originalsprachen: a.originalsprachen,
      youtubeUrl: a.youtube || null,
      dauerMinuten: a.dauer ? Number(a.dauer) : null,
      angabenGeprueft: a.geprueft,
    },
  })
  allesNeuLaden(a.nummer)
  return { ok: a.geprueft ? 'Gespeichert und als geprüft markiert.' : 'Gespeichert.', nr: Date.now() }
}

/** ja = bestätigen, nein = ablehnen (wird nicht wieder vorgeschlagen) */
export async function schlagwortSetzen(nummer: string, schlagwortId: string, zustand: 'ja' | 'nein') {
  await adminNoetig()
  const data = zustand === 'ja' ? { bestaetigt: true, abgelehnt: false } : { bestaetigt: false, abgelehnt: true }
  await prisma.sohbatSchlagwort.upsert({
    where: { sohbatNummer_schlagwortId: { sohbatNummer: nummer, schlagwortId } },
    create: { sohbatNummer: nummer, schlagwortId, ...data },
    update: data,
  })
  allesNeuLaden(nummer)
}

export async function alleVorschlaegeAnnehmen(nummer: string) {
  await adminNoetig()
  await prisma.sohbatSchlagwort.updateMany({ where: { sohbatNummer: nummer, bestaetigt: false, abgelehnt: false }, data: { bestaetigt: true } })
  allesNeuLaden(nummer)
}

export async function vorschlaegeNeu(nummer: string) {
  await adminNoetig()
  await vorschlaegeBerechnen(nummer)
  revalidatePath(`/redaktion/sohbats/${nummer}`)
}

// ---------- Schlagwort-Liste ----------

export type ListenMeldung = { ok?: string; fehler?: string; nr?: number } | undefined

const Namen = z.object({
  de: z.string().trim().min(1, 'Bitte alle Bezeichnungen ausfüllen.'),
  en: z.string().trim().min(1, 'Bitte alle Bezeichnungen ausfüllen.'),
  tr: z.string().trim().min(1, 'Bitte alle Bezeichnungen ausfüllen.'),
  fr: z.string().trim().min(1, 'Bitte alle Bezeichnungen ausfüllen.'),
  it: z.string().trim().min(1, 'Bitte alle Bezeichnungen ausfüllen.'),
  es: z.string().trim().min(1, 'Bitte alle Bezeichnungen ausfüllen.'),
  ar: z.string().trim().min(1, 'Bitte alle Bezeichnungen ausfüllen.'),
  begriffe: z.string(),
})

const begriffListe = (s: string) => [...new Set(s.split(/[,;\n]/).map((b) => b.trim().toLowerCase()).filter(Boolean))]

export async function schlagwortSpeichern(_: ListenMeldung, form: FormData): Promise<ListenMeldung> {
  await adminNoetig()
  const d = Namen.safeParse(Object.fromEntries(form))
  if (!d.success) return { fehler: d.error.issues[0].message, nr: Date.now() }
  const { begriffe, ...namen } = d.data
  const synonyme = begriffListe(begriffe)
  if (!synonyme.length) synonyme.push(...new Set(Object.values(namen).map((n) => n.toLowerCase())))
  const id = String(form.get('id') ?? '')
  if (id) {
    await prisma.schlagwort.update({ where: { id }, data: { ...namen, synonyme } })
  } else {
    const s = slug(namen.de)
    if (await prisma.schlagwort.findUnique({ where: { slug: s } })) return { fehler: `„${namen.de}“ gibt es schon.`, nr: Date.now() }
    await prisma.schlagwort.create({ data: { slug: s, ...namen, synonyme } })
  }
  allesNeuLaden()
  revalidatePath('/redaktion/schlagworte')
  return { ok: id ? 'Gespeichert.' : `„${namen.de}“ angelegt. Vorschläge neu berechnen, damit es bei passenden Sohbats erscheint.`, nr: Date.now() }
}

export async function alleNeuBerechnen(): Promise<ListenMeldung> {
  await adminNoetig()
  const r = await alleVorschlaegeBerechnen()
  revalidatePath('/redaktion', 'layout')
  return { ok: `${r.vorschlaege} offene Vorschläge für ${r.sohbats} Sohbats berechnet. Bestätigte und abgelehnte bleiben unverändert.`, nr: Date.now() }
}
