import { prisma } from '@/lib/prisma'
import { adminNoetig } from '@/lib/auth'
import { SPRACHEN } from '@/lib/i18n'
import { benutzerAendern } from './aktionen'
import { EinladungKnopf, NeuerBenutzer } from './formulare'

export const metadata = { title: 'Benutzer' }

export default async function Benutzer() {
  const ich = await adminNoetig()
  const alle = await prisma.benutzer.findMany({ orderBy: [{ aktiv: 'desc' }, { rolle: 'asc' }, { name: 'asc' }] })
  return (
    <main>
      <h1>Benutzer</h1>
      <p className="mut">Admins sehen und bearbeiten alles. Redakteurinnen und Redakteure prüfen und geben nur ihre Sprachen frei.</p>
      <div className="tw">
        <table className="stack">
          <thead><tr><th>Name</th><th>Rolle und Sprachen</th><th>Status</th><th>Einladung</th></tr></thead>
          <tbody>
            {alle.map((b) => (
              <tr key={b.id}>
                <td data-l="Name"><b>{b.name}</b><br /><small className="mut">{b.email}</small></td>
                <td data-l="Rolle">
                  <form action={benutzerAendern} className="b-form">
                    <input type="hidden" name="id" value={b.id} />
                    <select name="rolle" defaultValue={b.rolle} aria-label="Rolle" disabled={b.id === ich.id}>
                      <option value="REDAKTEUR">Redaktion</option>
                      <option value="ADMIN">Admin</option>
                    </select>
                    <span className="spr">
                      {SPRACHEN.map((l) => (
                        <label key={l} className="opt-r"><input type="checkbox" name="sprachen" value={l} defaultChecked={b.sprachen.includes(l)} /> {l.toUpperCase()}</label>
                      ))}
                    </span>
                    <label className="opt-r"><input type="checkbox" name="aktiv" defaultChecked={b.aktiv} disabled={b.id === ich.id} /> aktiv</label>
                    {b.id === ich.id && <><input type="hidden" name="rolle" value="ADMIN" /><input type="hidden" name="aktiv" value="on" /></>}
                    <button className="btn g klein">Speichern</button>
                  </form>
                </td>
                <td data-l="Status">{!b.aktiv ? 'Deaktiviert' : b.passwortHash ? `Zuletzt da: ${b.letzteAnmeldung?.toLocaleDateString('de-DE') ?? '–'}` : 'Einladung offen'}</td>
                <td data-l="Einladung"><EinladungKnopf id={b.id} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <NeuerBenutzer />
    </main>
  )
}
