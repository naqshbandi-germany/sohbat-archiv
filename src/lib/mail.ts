import 'server-only'
import { prisma } from './prisma'
import { istAdmin } from './rollen'

/*
 * Benachrichtigungen der Redaktion über Resend (https://resend.com), ohne zusätzliches Paket.
 * Variablen: RESEND_API_KEY (geheim), EMAIL_FROM (öffentlich, z. B. "Sohbat-Archiv <redaktion@example.org>"),
 * APP_URL (öffentlich, optional; sonst die Produktionsadresse von Vercel).
 * Fehlt RESEND_API_KEY oder EMAIL_FROM, wird nichts verschickt, nur protokolliert. Ein Fehler beim Versand
 * bricht nie die eigentliche Aktion ab.
 */

export const mailAktiv = () => !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM

export function basisUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '')
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  return 'http://localhost:3100'
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

type Mail = { an: { email: string; name: string }; betreff: string; absaetze: string[]; knopf?: { text: string; pfad: string }; fuss?: string }

/** Text- und HTML-Fassung; jede Mail beginnt mit „Salam alaykum {Name},“. */
export function mailInhalt(m: Mail) {
  const link = m.knopf ? `${basisUrl()}${m.knopf.pfad}` : null
  const fuss = m.fuss ?? 'Du bekommst diese Mail als Mitglied der Redaktion des Sohbat-Archivs. Abschalten kannst du sie in der Redaktion unter „Mein Profil“.'
  const text = [`Salam alaykum ${m.an.name},`, ...m.absaetze, ...(link ? [`${m.knopf!.text}: ${link}`] : []), '—', fuss].join('\n\n')
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.55;color:#222;max-width:560px">
<p>Salam alaykum ${esc(m.an.name)},</p>
${m.absaetze.map((a) => `<p>${esc(a)}</p>`).join('\n')}
${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#2f4596;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${esc(m.knopf!.text)}</a></p>` : ''}
<p style="font-size:12px;color:#777;margin-top:28px">${esc(fuss)}</p></div>`
  return { text, html }
}

export async function senden(m: Mail, pflicht = false) {
  const { text, html } = mailInhalt(m)
  if (!mailAktiv()) {
    console.info(`[Mail nicht verschickt, Versand nicht eingerichtet] an ${m.an.email}: ${m.betreff}`)
    return false
  }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [m.an.email], subject: m.betreff, text, html }),
    })
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
    return true
  } catch (e) {
    console.error(`[Mail fehlgeschlagen] an ${m.an.email}: ${m.betreff}`, e)
    if (pflicht) throw e
    return false
  }
}

type Empfaenger = { id: string; email: string; name: string; benachrichtigungen: boolean; aktiv: boolean; geloescht: boolean; passwortGesetzt: boolean }
const EMPF = { id: true, email: true, name: true, benachrichtigungen: true, aktiv: true, geloescht: true, passwortHash: true } as const
const alsEmpf = ({ passwortHash, ...b }: Omit<Empfaenger, 'passwortGesetzt'> & { passwortHash: string | null }): Empfaenger => ({ ...b, passwortGesetzt: !!passwortHash })
/** Nur aktive Personen mit gesetztem Passwort, die Benachrichtigungen nicht abgeschaltet haben. */
const erreichbar = (b: Empfaenger | null | undefined): b is Empfaenger => !!b && b.aktiv && !b.geloescht && b.benachrichtigungen && b.passwortGesetzt

async function fassungInfo(fassungId: string) {
  return prisma.fassung.findUniqueOrThrow({
    where: { id: fassungId },
    include: { zugeteiltAn: { select: EMPF }, sohbat: { select: { datum: true } } },
  })
}
const datum = (d: Date) => d.toLocaleDateString('de-DE', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })
const pfad = (f: { sohbatNummer: string; sprache: string }) => `/redaktion/${f.sohbatNummer}/${f.sprache}`

/** Fassung wurde vorgelegt: an die Chefredaktion der Sprache, ohne Chefredaktion an die Admins. */
export async function mailVorgelegt(fassungId: string, vonId: string) {
  const f = await fassungInfo(fassungId)
  const von = await prisma.benutzer.findUnique({ where: { id: vonId }, select: { name: true } })
  let an = await prisma.benutzer.findMany({ where: { chefSprachen: { has: f.sprache } }, select: EMPF })
  if (!an.length) an = (await prisma.benutzer.findMany({ where: { rolle: { in: ['SUPERADMIN', 'ADMIN'] } }, select: { ...EMPF, rolle: true } })).filter(istAdmin)
  for (const b of an.map(alsEmpf).filter(erreichbar)) {
    if (b.id === vonId) continue
    await senden({
      an: b, betreff: `Zur Freigabe: ${f.titel} (${f.sprache.toUpperCase()})`,
      absaetze: [`${von?.name ?? 'Jemand aus deinem Team'} hat die ${f.sprache.toUpperCase()}-Fassung der Sohbat vom ${datum(f.sohbat.datum)} fertig gemeldet: „${f.titel}“.`, 'Bitte prüfen und freigeben oder mit einem Kommentar zurückgeben.'],
      knopf: { text: 'Fassung öffnen', pfad: pfad(f) },
    })
  }
}

/** Zurückgegeben: an die zugeteilte Person. */
export async function mailZurueckgegeben(fassungId: string, vonId: string) {
  const f = await fassungInfo(fassungId)
  const b = f.zugeteiltAn && alsEmpf(f.zugeteiltAn)
  if (!erreichbar(b) || b.id === vonId) return
  const von = await prisma.benutzer.findUnique({ where: { id: vonId }, select: { name: true } })
  await senden({
    an: b, betreff: `Zurückgegeben: ${f.titel} (${f.sprache.toUpperCase()})`,
    absaetze: [`${von?.name ?? 'Die Chefredaktion'} hat die ${f.sprache.toUpperCase()}-Fassung „${f.titel}“ zur weiteren Bearbeitung zurückgegeben.`, 'Die Anmerkungen stehen als Kommentare an der Fassung.'],
    knopf: { text: 'Fassung öffnen', pfad: pfad(f) },
  })
}

/** Freigegeben: an die zugeteilte Person, wenn jemand anderes freigegeben hat. */
export async function mailFreigegeben(fassungId: string, vonId: string) {
  const f = await fassungInfo(fassungId)
  const b = f.zugeteiltAn && alsEmpf(f.zugeteiltAn)
  if (!erreichbar(b) || b.id === vonId) return
  await senden({
    an: b, betreff: `Freigegeben: ${f.titel} (${f.sprache.toUpperCase()})`,
    absaetze: [`Deine ${f.sprache.toUpperCase()}-Fassung „${f.titel}“ ist freigegeben und jetzt im Archiv zu lesen. Danke für deine Arbeit!`],
    knopf: { text: 'Im Archiv ansehen', pfad: `/${f.sprache}/${f.sohbatNummer}` },
  })
}

/** Neue Zuteilungen: eine Mail pro Person mit allen neuen Fassungen. */
export async function mailZugeteilt(zuteilungen: { fassungId: string; anId: string }[], vonId?: string) {
  const proPerson = new Map<string, string[]>()
  for (const z of zuteilungen) if (z.anId !== vonId) proPerson.set(z.anId, [...(proPerson.get(z.anId) ?? []), z.fassungId])
  for (const [anId, ids] of proPerson) {
    const b = await prisma.benutzer.findUnique({ where: { id: anId }, select: EMPF })
    const e = b && alsEmpf(b)
    if (!erreichbar(e)) continue
    const fs = await prisma.fassung.findMany({ where: { id: { in: ids } }, include: { sohbat: { select: { datum: true } } }, orderBy: { sohbat: { datum: 'asc' } } })
    const eine = fs.length === 1
    await senden({
      an: e, betreff: eine ? `Neu für dich: ${fs[0].titel} (${fs[0].sprache.toUpperCase()})` : `${fs.length} neue Übersetzungen für dich`,
      absaetze: [
        eine ? 'Dir wurde eine Übersetzung zur Bearbeitung zugeteilt:' : `Dir wurden ${fs.length} Übersetzungen zur Bearbeitung zugeteilt:`,
        ...fs.map((f) => `• ${f.sprache.toUpperCase()}, ${datum(f.sohbat.datum)}: „${f.titel}“ – ${basisUrl()}${pfad(f)}`),
        'Wenn du fertig bist, klicke in der Redaktion auf „Fertig: zur Freigabe vorlegen“.',
      ],
      knopf: { text: 'Zur Redaktion', pfad: '/redaktion' },
    })
  }
}

/** Einladung mit Link zum Passwort-Setzen (immer, unabhängig von Benachrichtigungen). */
export async function mailEinladung(an: { email: string; name: string }, linkPfad: string, vonName: string) {
  return senden({
    an, betreff: 'Einladung in die Redaktion des Sohbat-Archivs',
    absaetze: [
      `${vonName} hat dich in die Redaktion des Sohbat-Archivs eingeladen. Dort werden die Sohbats geprüft und in mehrere Sprachen übersetzt.`,
      'Über den Knopf legst du dein Passwort fest. Der Link ist 7 Tage gültig.',
    ],
    knopf: { text: 'Passwort festlegen', pfad: linkPfad },
    fuss: 'Du bekommst diese Mail, weil dich jemand in die Redaktion des Sohbat-Archivs eingeladen hat. Wenn du damit nichts anfangen kannst, ignoriere sie einfach.',
  })
}
