import { prisma } from '@/lib/prisma'
import { adminNoetig } from '@/lib/auth'
import { SPRACHEN, TEXTE } from '@/lib/i18n'
import { NeuBerechnen, SchlagwortZeile } from './formulare'

export const metadata = { title: 'Schlagworte' }

export default async function Schlagworte() {
  await adminNoetig()
  const liste = await prisma.schlagwort.findMany({
    orderBy: { de: 'asc' },
    include: { _count: { select: { sohbats: { where: { bestaetigt: true } } } } },
  })
  const offen = await prisma.sohbatSchlagwort.groupBy({ by: ['schlagwortId'], where: { bestaetigt: false, abgelehnt: false }, _count: true })
  return (
    <main>
      <h1>Schlagworte</h1>
      <p className="mut">
        Jedes Schlagwort hat eine Bezeichnung in allen Sprachen des Archivs. Die Suchbegriffe sind Wortanfänge, an denen es im
        deutschen oder englischen Text erkannt wird („vertrau“ findet „vertrauen“). Mit „=“ am Ende zählt nur das ganze Wort.
      </p>
      <NeuBerechnen />
      <div className="sw-tabelle">
        <div className="sw-th">{SPRACHEN.map((l) => <span key={l}>{TEXTE.de.sprachname[l]}</span>)}<span>Suchbegriffe</span><span>Sohbats</span><span /></div>
        {liste.map((s) => (
          <SchlagwortZeile key={s.id} s={{ id: s.id, de: s.de, en: s.en, tr: s.tr, fr: s.fr, it: s.it, es: s.es, ar: s.ar, begriffe: s.synonyme.join(', ') }}
            anzahl={s._count.sohbats} offen={offen.find((o) => o.schlagwortId === s.id)?._count ?? 0} />
        ))}
        <SchlagwortZeile s={{ id: '', de: '', en: '', tr: '', fr: '', it: '', es: '', ar: '', begriffe: '' }} anzahl={0} offen={0} />
      </div>
    </main>
  )
}
