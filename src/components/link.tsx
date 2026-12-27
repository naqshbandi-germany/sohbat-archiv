import NextLink from 'next/link'
import type { ComponentProps } from 'react'

/**
 * Link ohne Vorabladen. Next lädt sonst jeden sichtbaren Link im Voraus: Ein Besuch der Übersicht löste so
 * über 60 Server-Aufrufe aus (Filter, Sohbats) und verbrauchte das CPU-Kontingent bei Vercel.
 */
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />
}
