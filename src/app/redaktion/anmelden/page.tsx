import { redirect } from 'next/navigation'
import { aktuellerBenutzer } from '@/lib/auth'
import { anmeldenAktion } from '../aktionen'
import { Formular } from '../formular'

export const metadata = { title: 'Anmelden' }

export default async function Anmelden() {
  if (await aktuellerBenutzer()) redirect('/redaktion')
  return (
    <main className="schmal">
      <h1>Anmelden</h1>
      <p className="mut">Für Admins, Redakteurinnen und Redakteure. Zugang gibt es per Einladung vom Admin.</p>
      <Formular aktion={anmeldenAktion} knopf="Anmelden" felder={[
        { name: 'email', label: 'E-Mail-Adresse', typ: 'email', auto: 'username' },
        { name: 'passwort', label: 'Passwort', typ: 'password', auto: 'current-password' },
      ]} />
    </main>
  )
}
