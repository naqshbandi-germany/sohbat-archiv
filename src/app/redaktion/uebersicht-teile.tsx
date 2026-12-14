'use client'

import { useActionState } from 'react'
import { automatisch, zuteilen } from './zuteilen'

type Kandidat = { id: string; name: string; chef: boolean; offen: number; passt: boolean; grund: string | null }

/** Auswahl „Zugeteilt an“, speichert beim Ändern. Ungeeignete stehen am Ende mit Grund. */
export function Zuteilung({ fassung, an, team }: { fassung: string; an: string | null; team: Kandidat[] }) {
  const sortiert = [...team].sort((a, b) => Number(b.passt) - Number(a.passt))
  return (
    <form key={an ?? ''} action={zuteilen}>
      <input type="hidden" name="fassung" value={fassung} />
      <select className="zuteil" name="an" defaultValue={an ?? ''} aria-label="Zugeteilt an" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        <option value="">– niemand –</option>
        {sortiert.map((k) => (
          <option key={k.id} value={k.id}>
            {k.name}{k.chef ? ' (Chef)' : ''} · {k.offen} offen{k.grund ? ` · ${k.grund}` : ''}
          </option>
        ))}
      </select>
    </form>
  )
}

export function AutoZuteilen({ sprache }: { sprache: string | null }) {
  const [m, senden, laeuft] = useActionState(automatisch, undefined)
  return (
    <form action={senden} className="zeile">
      <input type="hidden" name="sprache" value={sprache ?? ''} />
      <button className="btn g klein" disabled={laeuft}>Offene automatisch zuteilen</button>
      {m && <span className="mut" role="status">{m}</span>}
    </form>
  )
}
