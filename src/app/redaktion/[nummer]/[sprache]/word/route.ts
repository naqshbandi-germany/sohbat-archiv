import { createHash } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { aktuellerBenutzer } from '@/lib/auth'
import { darfBearbeiten } from '@/lib/rollen'
import { EIGENNAME, TEXTE, datumLang, istSprache } from '@/lib/i18n'
import { PROP_FASSUNG, PROP_STAND, absaetzeZusammenfuehren, wordErzeugen, wordLesen } from '@/lib/word'

const MAX_BYTES = 4 * 1024 * 1024
const absaetzeVon = (text: string) => text.split(/\n+/).map((z) => z.trim()).filter(Boolean)
const vergleich = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()

async function laden(nummer: string, sprache: string) {
  return prisma.fassung.findUnique({
    where: { sohbatNummer_sprache: { sohbatNummer: nummer, sprache } },
    include: {
      sohbat: { include: { sprecher: true, ort: true } },
      kommentare: { orderBy: { erstelltAm: 'asc' }, include: { autor: { select: { name: true } } } },
    },
  })
}

/** Fassung als Word-Datei mit den offenen Kommentaren. */
export async function GET(_: Request, ctx: RouteContext<'/redaktion/[nummer]/[sprache]/word'>) {
  const b = await aktuellerBenutzer()
  if (!b) return new Response('Bitte anmelden.', { status: 401 })
  const { nummer, sprache } = await ctx.params
  if (!istSprache(sprache)) return new Response('Unbekannte Sprache', { status: 404 })
  const f = await laden(nummer, sprache)
  if (!f) return new Response('Fassung nicht gefunden', { status: 404 })
  const s = f.sohbat, t = TEXTE[sprache]
  const angaben = [
    `Sohbat ${s.sprecher.name}`,
    [t.anlaesse[s.anlass] + (s.anlassZusatz ? ` (${s.anlassZusatz})` : ''), datumLang(s.datum, sprache), s.ort?.name].filter(Boolean).join(', '),
    EIGENNAME[sprache],
  ].join(' · ')
  const buf = await wordErzeugen({
    // in der Korrektur die Arbeitskopie
    titel: f.korrekturText != null ? f.korrekturTitel ?? f.titel : f.titel, angaben, text: f.korrekturText ?? f.text, sprache, fassungId: f.id, stand: f.aktualisiertAm.toISOString(),
    kommentare: f.kommentare.filter((k) => !k.erledigt).map((k) => ({ text: k.text, autor: k.autor?.name ?? 'Claude', zitat: k.zitat, absatz: k.absatz, datum: k.erstelltAm })),
  })
  return new Response(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="sohbat-${nummer}_${sprache}_redaktion.docx"`,
      'Cache-Control': 'no-store',
    },
  })
}

/** Bearbeitete Word-Datei übernehmen: Text als neue Version, Kommentare abgleichen. */
export async function POST(req: Request, ctx: RouteContext<'/redaktion/[nummer]/[sprache]/word'>) {
  const b = await aktuellerBenutzer()
  if (!b) return Response.json({ fehler: 'Bitte anmelden.' }, { status: 401 })
  const { nummer, sprache } = await ctx.params
  if (!istSprache(sprache) || !darfBearbeiten(b, sprache)) return Response.json({ fehler: 'Keine Berechtigung für diese Sprache.' }, { status: 403 })
  const f = await laden(nummer, sprache)
  if (!f) return Response.json({ fehler: 'Fassung nicht gefunden.' }, { status: 404 })
  const korrektur = f.status === 'FREIGEGEBEN'
  if (korrektur && f.korrekturText == null) {
    return Response.json({ fehler: 'Diese Fassung ist freigegeben. Zum Ändern zuerst im Editor „Korrektur beginnen“.' }, { status: 403 })
  }
  const arbeit = korrektur ? { titel: f.korrekturTitel ?? f.titel, text: f.korrekturText! } : { titel: f.titel, text: f.text }

  const form = await req.formData()
  const datei = form.get('datei')
  if (!(datei instanceof File) || !datei.size) return Response.json({ fehler: 'Bitte eine Word-Datei auswählen.' }, { status: 400 })
  if (datei.size > MAX_BYTES) return Response.json({ fehler: 'Die Datei ist zu groß (höchstens 4 MB).' }, { status: 400 })
  if (!/\.docx$/i.test(datei.name)) return Response.json({ fehler: 'Bitte eine .docx-Datei hochladen (in Word „Speichern unter“ → Word-Dokument).' }, { status: 400 })
  const bytes = new Uint8Array(await datei.arrayBuffer())

  let w
  try { w = await wordLesen(bytes) } catch { return Response.json({ fehler: 'Die Datei lässt sich nicht als Word-Dokument lesen.' }, { status: 400 }) }
  const zugehoerig = w.eigenschaften[PROP_FASSUNG]
  if (zugehoerig && zugehoerig !== f.id) {
    return Response.json({ fehler: 'Diese Word-Datei gehört zu einer anderen Sohbat oder Sprache. Bitte die richtige Datei hochladen.' }, { status: 400 })
  }
  const stand = w.eigenschaften[PROP_STAND]
  if (stand && stand !== f.aktualisiertAm.toISOString() && form.get('erzwingen') !== '1') {
    return Response.json({
      konflikt: true,
      fehler: 'Diese Fassung wurde geändert, nachdem die Word-Datei heruntergeladen wurde. Beim Übernehmen werden diese späteren Änderungen überschrieben (sie bleiben im Verlauf).',
    }, { status: 409 })
  }
  if (!w.absaetze.length) return Response.json({ fehler: 'In der Datei steht kein Text.' }, { status: 400 })

  const alt = absaetzeVon(arbeit.text)
  const absaetze = absaetzeZusammenfuehren(alt, w.absaetze)
  const text = absaetze.join('\n\n')
  const titel = w.titel?.trim() || arbeit.titel
  const textNeu = text !== alt.join('\n\n'), titelNeu = titel !== arbeit.titel
  const geaendert = absaetze.filter((a) => !alt.includes(a)).length + Math.max(0, alt.length - absaetze.length)

  // Kommentare: gleiche Texte gehören zusammen; in Word erledigte oder gelöschte werden erledigt, neue kommen dazu
  const offen = f.kommentare.filter((k) => !k.erledigt)
  const gesehen = new Set<string>()
  const erledigen: string[] = []
  const neu: { zitat: string | null; absatz: number | null; text: string }[] = []
  for (const k of w.kommentare) {
    const treffer = offen.find((o) => !gesehen.has(o.id) && vergleich(o.text) === vergleich(k.text))
    if (treffer) { gesehen.add(treffer.id); if (k.erledigt) erledigen.push(treffer.id); continue }
    if (k.erledigt) continue
    const fremd = k.autor && k.autor !== b.name ? `${k.autor}: ` : ''
    neu.push({ zitat: k.zitat?.slice(0, 1000) ?? null, absatz: k.absatz, text: `${k.antwort ? '↳ ' : ''}${fremd}${k.text}` })
  }
  for (const o of offen) if (!gesehen.has(o.id)) erledigen.push(o.id)

  const sha = createHash('sha256').update(bytes).digest('hex')
  await prisma.$transaction([
    ...(textNeu || titelNeu ? [
      prisma.fassung.update({ where: { id: f.id }, data: { zwischenTitel: null, zwischenText: null, zwischenAm: null, zwischenVonId: null, ...(korrektur ? { korrekturTitel: titel, korrekturText: text } : { titel, text, ...(f.status === 'ENTWURF' && { status: 'IN_PRUEFUNG' as const }) }) } }),
      prisma.fassungVersion.create({ data: { fassungId: f.id, titel, text, autorId: b.id, notiz: `Word: ${datei.name}`.slice(0, 200) } }),
    ] : []),
    prisma.kommentar.updateMany({ where: { id: { in: erledigen } }, data: { erledigt: true } }),
    ...neu.map((k) => prisma.kommentar.create({ data: { fassungId: f.id, autorId: b.id, ...k } })),
    // Sicherung der hochgeladenen Datei
    prisma.datei.upsert({
      where: { sohbatNummer_sha256: { sohbatNummer: nummer, sha256: sha } },
      create: { sohbatNummer: nummer, sprache, art: 'DOCX', dateiname: datei.name.slice(0, 200), mimeTyp: datei.type || 'application/octet-stream', groesse: bytes.length, sha256: sha, inhalt: Buffer.from(bytes) },
      update: {},
    }),
  ])
  revalidatePath(`/redaktion/${nummer}/${sprache}`)
  revalidatePath('/redaktion')
  revalidatePath(`/${sprache}/${nummer}`)

  const teile = [
    textNeu ? `${geaendert} Absätze geändert` : 'Text unverändert',
    ...(titelNeu ? [`Titel: „${titel}“`] : []),
    ...(w.kopf.length ? [`Kopfzeilen weggelassen: ${w.kopf.map((k) => `„${k}“`).join(', ')}`] : []),
    `${neu.length} neue Kommentare`,
    `${erledigen.length} Kommentare erledigt`,
  ]
  return Response.json({ ok: true, meldung: `Word-Datei übernommen: ${teile.join(', ')}.` })
}
