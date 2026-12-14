import 'server-only'
import { prisma } from './prisma'
import { kannQuelle, kannZielsprache, kenntnisseLesen } from './rollen'

export type Kandidat = { id: string; name: string; chef: boolean; offen: number; passt: boolean; grund: string | null }

type Mitglied = { id: string; name: string; chef: boolean; offen: number; kenntnisse: ReturnType<typeof kenntnisseLesen> }

/** Aktive Mitglieder des Sprachteams mit Zahl ihrer offenen Zuteilungen. */
export async function teamLaden(sprache: string): Promise<Mitglied[]> {
  const leute = await prisma.benutzer.findMany({
    where: { aktiv: true, geloescht: false, rolle: 'REDAKTEUR', sprachen: { has: sprache } },
    include: { _count: { select: { zuteilungen: { where: { status: { not: 'FREIGEGEBEN' } } } } } },
    orderBy: { name: 'asc' },
  })
  return leute.map((b) => ({ id: b.id, name: b.name, chef: b.chefSprachen.includes(sprache), offen: b._count.zuteilungen, kenntnisse: kenntnisseLesen(b.kenntnisse) }))
}

/** Eignung für eine Sohbat: Zielsprache fließend oder Muttersprache, Original mindestens gut. */
export function bewerten(team: Mitglied[], sprache: string, originalsprachen: string[]): Kandidat[] {
  return team.map(({ kenntnisse: k, ...m }) => {
    const quelle = !originalsprachen.length || originalsprachen.some((o) => o === sprache || kannQuelle(k, o))
    const grund = !kannZielsprache(k, sprache) ? `${sprache.toUpperCase()} nicht fließend` : !quelle ? `versteht ${originalsprachen.map((o) => o.toUpperCase()).join('/')} nicht` : null
    return { ...m, passt: !grund, grund }
  })
}

export async function teamFuer(sprache: string, originalsprachen: string[] = []) {
  return bewerten(await teamLaden(sprache), sprache, originalsprachen)
}

/**
 * Teilt offene, noch niemandem zugeteilte Fassungen automatisch zu: an geeignete Teammitglieder mit den
 * wenigsten offenen Aufgaben; die Chefredaktion nur, wenn sonst niemand passt. Gibt die neuen Zuteilungen zurück.
 */
export async function automatischZuteilen(sprachen: string[]) {
  const offen = await prisma.fassung.findMany({
    where: { sprache: { in: sprachen }, zugeteiltAnId: null, status: { in: ['ENTWURF', 'IN_PRUEFUNG'] } },
    include: { sohbat: { select: { originalsprachen: true, datum: true } } },
    orderBy: { sohbat: { datum: 'asc' } },
  })
  const teams = new Map<string, Mitglied[]>()
  const neu: { fassungId: string; anId: string }[] = []
  for (const f of offen) {
    if (f.sohbat.originalsprachen.includes(f.sprache)) continue // Abschrift im Original: keine Übersetzung
    if (!teams.has(f.sprache)) teams.set(f.sprache, await teamLaden(f.sprache))
    const team = teams.get(f.sprache)!
    const passend = bewerten(team, f.sprache, f.sohbat.originalsprachen).filter((k) => k.passt)
    const ohneChef = passend.filter((k) => !k.chef)
    const wahl = (ohneChef.length ? ohneChef : passend).sort((a, b) => a.offen - b.offen)[0]
    if (!wahl) continue
    await prisma.fassung.update({ where: { id: f.id }, data: { zugeteiltAnId: wahl.id } })
    team.find((x) => x.id === wahl.id)!.offen++ // Last aus diesem Lauf mitzählen
    neu.push({ fassungId: f.id, anId: wahl.id })
  }
  return neu
}
