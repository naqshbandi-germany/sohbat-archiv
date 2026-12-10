import { prisma } from '@/lib/prisma'
import { sha256 } from '@/lib/auth'
import { passwortSetzenAktion } from '../../aktionen'
import { Formular } from '../../formular'

export const metadata = { title: 'Passwort festlegen' }

export default async function Einladung({ params }: PageProps<'/redaktion/einladung/[token]'>) {
  const { token } = await params
  const b = await prisma.benutzer.findUnique({ where: { einladungHash: sha256(token) }, select: { name: true, einladungBis: true, aktiv: true } })
  const gueltig = b && b.aktiv && b.einladungBis && b.einladungBis > new Date()
  return (
    <main className="schmal">
      <h1>{gueltig ? `Salam alaykum ${b.name}` : 'Link abgelaufen'}</h1>
      {gueltig ? (
        <>
          <p className="mut">Lege ein Passwort für die Redaktion fest (mindestens 10 Zeichen). Danach bist du angemeldet.</p>
          <Formular aktion={passwortSetzenAktion} knopf="Passwort speichern" felder={[
            { name: 'token', label: '', wert: token, versteckt: true },
            { name: 'passwort', label: 'Neues Passwort', typ: 'password', auto: 'new-password' },
            { name: 'wiederholung', label: 'Passwort wiederholen', typ: 'password', auto: 'new-password' },
          ]} />
        </>
      ) : (
        <p>Dieser Einladungslink ist nicht mehr gültig. Bitte beim Admin einen neuen anfordern.</p>
      )}
    </main>
  )
}
