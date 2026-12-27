import { revalidateTag } from 'next/cache'

/** Marke aller zwischengespeicherten öffentlichen Inhalte (Übersicht und Leseseiten) */
export const ARCHIV = 'archiv'

/** Sicherheitsnetz, falls Daten an der Website vorbei geändert werden (skripte/import.ts, SQL): ein Tag */
export const HALTBAR = 86400

/**
 * Nach jeder Änderung an öffentlichen Inhalten aufrufen (Freigabe, Rücknahme, PDF, Angaben, Schlagworte, Upload):
 * Der nächste Aufruf berechnet Übersicht und Leseseiten neu. Nur in Server Actions und Route Handlers.
 */
export function archivGeaendert() {
  revalidateTag(ARCHIV, { expire: 0 })
}
