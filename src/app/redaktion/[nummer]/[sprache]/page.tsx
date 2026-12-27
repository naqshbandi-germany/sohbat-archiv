import Link from '@/components/link'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { anmeldungNoetig } from '@/lib/auth'
import { darfBearbeiten, darfFreigeben } from '@/lib/rollen'
import { TEXTE, datumLang, istSprache } from '@/lib/i18n'
import { bewerten, teamLaden } from '@/lib/zuteilung'
import { Zuteilung } from '../../uebersicht-teile'
import { Editor, type PdfZustand } from './editor'
import { pdfMerkmal } from '@/lib/pdf'

// Freigeben und „PDF neu erzeugen“ setzen ein PDF mit Chromium (einige Sekunden)
export const maxDuration = 60

const absaetze = (text: string) => text.split(/\n+/).map((z) => z.trim()).filter(Boolean)

export async function generateMetadata({ params }: PageProps<'/redaktion/[nummer]/[sprache]'>) {
  const { nummer, sprache } = await params
  return { title: `${nummer} ${sprache.toUpperCase()}` }
}

export default async function Bearbeiten({ params }: PageProps<'/redaktion/[nummer]/[sprache]'>) {
  const b = await anmeldungNoetig()
  const { nummer, sprache } = await params
  if (!istSprache(sprache)) notFound()
  const s = await prisma.sohbat.findUnique({
    where: { nummer },
    include: {
      sprecher: true, ort: true,
      fassungen: {
        include: {
          kommentare: { orderBy: { erstelltAm: 'asc' }, include: { autor: { select: { name: true } } } },
          versionen: { orderBy: { erstelltAm: 'desc' }, take: 12, select: { id: true, erstelltAm: true, notiz: true, autor: { select: { name: true } } } },
          freigegebenVon: { select: { name: true } },
          zugeteiltAn: { select: { id: true, name: true } },
          zwischenVon: { select: { name: true } },
        },
      },
    },
  })
  const f = s?.fassungen.find((x) => x.sprache === sprache)
  if (!s || !f) notFound()
  // Vorlage: Fassung in der Originalsprache (bzw. die erste andere freigegebene)
  const quelle =
    s.originalsprachen.map((o) => s.fassungen.find((x) => x.sprache === o && x.sprache !== sprache)).find(Boolean) ??
    s.fassungen.find((x) => x.sprache !== sprache && x.status === 'FREIGEGEBEN') ?? null
  const t = TEXTE.de
  const chef = darfFreigeben(b, sprache)
  const neuestesPdf = await prisma.datei.findFirst({ where: { sohbatNummer: nummer, sprache, art: 'PDF' }, orderBy: { erstelltAm: 'desc' }, select: { id: true } })
  const pdfZustand: PdfZustand = f.pdfDateiId && neuestesPdf?.id === f.pdfDateiId
    ? (f.pdfMerkmal === pdfMerkmal(f.titel, f.text) ? 'aktuell' : 'veraltet')
    : neuestesPdf ? 'hochgeladen' : 'keins'
  const korrektur = f.status === 'FREIGEGEBEN' && f.korrekturText != null
  // automatisch gesicherter Zwischenstand: nur wenn bearbeitbar und neuer als die gespeicherte Fassung
  const zwischenstand = f.zwischenText != null && f.zwischenAm && f.zwischenAm > f.aktualisiertAm && darfBearbeiten(b, sprache) && (f.status !== 'FREIGEGEBEN' || korrektur)
    ? { titel: f.zwischenTitel ?? f.titel, absaetze: absaetze(f.zwischenText), am: f.zwischenAm.toISOString(), von: f.zwischenVon?.name ?? null, eigen: f.zwischenVonId === b.id }
    : null

  return (
    <main className="breit">
      <p className="back"><Link href="/redaktion">← Übersicht</Link></p>
      <div className="meta">
        <span className={`an an-k a-${s.anlass}`}>{t.anlaesse[s.anlass]}{s.anlassZusatz ? ` · ${s.anlassZusatz}` : ''}</span>
        <span>{datumLang(s.datum, 'de')}</span>
        <span>{s.sprecher.name}</span>
        {s.ort && <span>{s.ort.name}</span>}
        <span>Nr. {s.nummer}</span>
        <span>Original: {s.originalsprachen.map((o) => t.sprachname[o as keyof typeof t.sprachname] ?? o).join(', ')}</span>
        <span className="zut">Zugeteilt an:{' '}
          {darfFreigeben(b, sprache) && (f.status !== 'FREIGEGEBEN' || f.korrekturText != null)
            ? <Zuteilung fassung={f.id} an={f.zugeteiltAn?.id ?? null} team={bewerten(await teamLaden(sprache), sprache, s.originalsprachen)} />
            : <b>{f.zugeteiltAn?.name ?? '–'}</b>}
        </span>
      </div>
      <Editor
        fassungId={f.id}
        sprache={sprache}
        sprachname={t.sprachname[sprache]}
        darf={darfBearbeiten(b, sprache)}
        chef={chef}
        pdf={{ zustand: pdfZustand, id: neuestesPdf?.id ?? null }}
        korrektur={korrektur ? f.korrekturStatus ?? 'IN_PRUEFUNG' : null}
        ausgabe={f.ausgabe}
        status={f.status}
        maschinell={f.maschinell}
        stand={f.aktualisiertAm.toISOString()}
        titel={korrektur ? f.korrekturTitel ?? f.titel : f.titel}
        absaetze={absaetze(korrektur ? f.korrekturText! : f.text)}
        quelle={quelle ? { sprache: quelle.sprache, sprachname: t.sprachname[quelle.sprache as keyof typeof t.sprachname] ?? quelle.sprache, titel: quelle.titel, absaetze: absaetze(quelle.text) } : null}
        kommentare={f.kommentare.map((k) => ({ id: k.id, zitat: k.zitat, absatz: k.absatz, text: k.text, autor: k.autor?.name ?? 'Claude', erledigt: k.erledigt, datum: k.erstelltAm.toLocaleDateString('de-DE') }))}
        versionen={f.versionen.map((v) => ({ id: v.id, wer: v.autor?.name ?? (v.notiz?.startsWith('Import') ? 'Import' : 'Claude'), wann: v.erstelltAm.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) }))}
        freigabe={f.freigegebenAm ? `${f.freigegebenVon?.name ?? 'Import'}, ${f.freigegebenAm.toLocaleDateString('de-DE')}` : null}
        andere={s.fassungen.filter((x) => x.sprache !== sprache).map((x) => ({ sprache: x.sprache, status: x.status }))}
        nummer={s.nummer}
        zwischenstand={zwischenstand}
      />
    </main>
  )
}
