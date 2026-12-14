/** Rollen, Sprachteams und Sprachkenntnisse (auch im Browser nutzbar, ohne Datenbank). */

// „keine / wenig“ wird gespeichert, damit man sieht, dass die Angabe gemacht wurde; ohne Eintrag gilt „k. A.“
export const STUFEN = ['MUTTERSPRACHE', 'FLIESSEND', 'GUT', 'KEINE'] as const
export type Stufe = (typeof STUFEN)[number]
export const STUFE_NAME: Record<Stufe, string> = { MUTTERSPRACHE: 'Muttersprache', FLIESSEND: 'fließend', GUT: 'gut', KEINE: 'keine / wenig' }
export const STUFE_KURZ: Record<Stufe, string> = { MUTTERSPRACHE: 'M', FLIESSEND: 'F', GUT: 'G', KEINE: '–' }
export const STUFE_HILFE: Record<Stufe, string> = {
  MUTTERSPRACHE: 'aufgewachsen mit der Sprache',
  FLIESSEND: 'sicher in Wort und Schrift, auch bei religiösen Begriffen (etwa C1/C2)',
  GUT: 'versteht gesprochene und geschriebene Texte sicher, schreibt aber nicht stilsicher (etwa B2)',
  KEINE: 'reicht nicht zum Übersetzen oder als Vorlage',
}
/** „k. A.“: noch nichts angegeben (Voreinstellung). */
export const KEINE_ANGABE = 'k. A. (nicht bekannt)'
export type Kenntnisse = Partial<Record<string, Stufe>>

export function kenntnisseLesen(json: unknown): Kenntnisse {
  if (!json || typeof json !== 'object') return {}
  return Object.fromEntries(Object.entries(json as Record<string, unknown>).filter(([, v]) => STUFEN.includes(v as Stufe))) as Kenntnisse
}

/** Übersetzen in eine Sprache: Muttersprache oder fließend. */
export const kannZielsprache = (k: Kenntnisse, sprache: string) => k[sprache] === 'MUTTERSPRACHE' || k[sprache] === 'FLIESSEND'
/** Original als Vorlage lesen: mindestens gut. */
export const kannQuelle = (k: Kenntnisse, sprache: string) => !!k[sprache] && k[sprache] !== 'KEINE'

/** Originale sind Deutsch oder Englisch: Wer übersetzt, muss mindestens eine davon gut verstehen. */
export const ORIGINALSPRACHEN = ['de', 'en'] as const
export const kannOriginal = (k: Kenntnisse) => ORIGINALSPRACHEN.some((l) => kannQuelle(k, l))
export const OHNE_ORIGINAL = 'Für ein Sprachteam braucht es mindestens gute Kenntnisse in Deutsch oder Englisch, den Sprachen der Originale.'

export type Person = { rolle: 'SUPERADMIN' | 'ADMIN' | 'REDAKTEUR'; sprachen: string[]; chefSprachen: string[] }

export const istAdmin = (b: Pick<Person, 'rolle'>) => b.rolle === 'SUPERADMIN' || b.rolle === 'ADMIN'
/** Bearbeiten, kommentieren, zur Freigabe vorlegen: Mitglieder des Sprachteams. */
export const darfBearbeiten = (b: Person, sprache: string) => istAdmin(b) || b.sprachen.includes(sprache) || b.chefSprachen.includes(sprache)
/** Freigeben, zurückziehen, zuteilen: Chefredaktion der Sprache und Admins. */
export const darfFreigeben = (b: Person, sprache: string) => istAdmin(b) || b.chefSprachen.includes(sprache)
/** Wen darf jemand einladen, ändern, löschen? Super-Admin alle, Admin nur Redaktion. */
export const darfVerwalten = (ich: Pick<Person, 'rolle'>, ziel: Pick<Person, 'rolle'>) =>
  ich.rolle === 'SUPERADMIN' || (ich.rolle === 'ADMIN' && ziel.rolle === 'REDAKTEUR')

export const ROLLE_NAME = { SUPERADMIN: 'Super-Admin', ADMIN: 'Admin', REDAKTEUR: 'Redaktion' } as const

export const STATUS_NAME = { ENTWURF: 'Entwurf', IN_PRUEFUNG: 'In Bearbeitung', ZUR_FREIGABE: 'Zur Freigabe', FREIGEGEBEN: 'Freigegeben' } as const
