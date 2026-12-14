import { prisma } from '@/lib/prisma'
import { anmeldungNoetig } from '@/lib/auth'
import { ROLLE_NAME, kenntnisseLesen } from '@/lib/rollen'
import { TEXTE, type Sprache } from '@/lib/i18n'
import { Benachrichtigungen, MeineKenntnisse } from '../benutzer/formulare'

export const metadata = { title: 'Mein Profil' }

export default async function Profil() {
  const ich = await anmeldungNoetig()
  const b = await prisma.benutzer.findUniqueOrThrow({ where: { id: ich.id } })
  const n = (l: string) => TEXTE.de.sprachname[l as Sprache] ?? l
  return (
    <main>
      <h1>Mein Profil</h1>
      <p>
        <b>{b.name}</b> · {b.email} · {ROLLE_NAME[b.rolle]}
        {b.rolle === 'REDAKTEUR' && <><br />Teams: {b.sprachen.map((l) => `${n(l)}${b.chefSprachen.includes(l) ? ' (Chefredaktion)' : ''}`).join(', ') || '–'}</>}
      </p>
      <MeineKenntnisse kenntnisse={kenntnisseLesen(b.kenntnisse)} />
      <Benachrichtigungen an={b.benachrichtigungen} />
    </main>
  )
}
