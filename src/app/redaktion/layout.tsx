import type { Metadata } from 'next'
import Link from '@/components/link'
import { SCHRIFTEN } from '@/lib/schriften'
import { aktuellerBenutzer } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { ROLLE_NAME, istAdmin } from '@/lib/rollen'
import { abmeldenAktion } from './aktionen'
import '../globals.css'

export const metadata: Metadata = {
  title: { default: 'Redaktion · Sohbat-Archiv', template: '%s · Redaktion' },
  robots: { index: false, follow: false },
}

export default async function RedaktionLayout({ children }: LayoutProps<'/redaktion'>) {
  const b = await aktuellerBenutzer()
  // Hinweis im Menü: Fassungen, die auf die eigene Freigabe warten
  const wartet = b ? await prisma.fassung.count({ where: { OR: [{ status: 'ZUR_FREIGABE' }, { korrekturStatus: 'ZUR_FREIGABE' }], ...(istAdmin(b) ? {} : { sprache: { in: b.chefSprachen } }) } }) : 0
  return (
    <html lang="de" className={SCHRIFTEN}>
      <body className="red">
        <header className="top">
          <div className="bar">
            <Link className="brand" href="/redaktion">
              <svg viewBox="0 0 40 40" aria-hidden="true"><g fill="none" stroke="#fff" strokeWidth="2.4"><rect x="8" y="8" width="24" height="24" /><rect x="8" y="8" width="24" height="24" transform="rotate(45 20 20)" /></g><circle cx="20" cy="20" r="4" fill="#4cc3c0" /></svg>
              Redaktion
            </Link>
            {b && (
              <nav className="rnav" aria-label="Redaktion">
                <Link href="/redaktion">Übersicht{wartet > 0 && <span className="nav-zahl" title="Wartet auf deine Freigabe">{wartet}</span>}</Link>
                {istAdmin(b) && <><Link href="/redaktion/sohbats">Sohbats prüfen</Link><Link href="/redaktion/schlagworte">Schlagworte</Link><Link href="/redaktion/benutzer">Benutzer</Link><Link href="/redaktion/statistik">Statistik</Link></>}
                {!istAdmin(b) && b.chefSprachen.length > 0 && <Link href="/redaktion/team">Mein Team</Link>}
                <Link href="/de">Website</Link>
                <Link className="wer" href="/redaktion/profil" title="Mein Profil">{b.name} · {istAdmin(b) ? ROLLE_NAME[b.rolle] : b.sprachen.map((s) => s.toUpperCase() + (b.chefSprachen.includes(s) ? ' (Chef)' : '')).join(', ')}</Link>
                <form action={abmeldenAktion}><button className="abm">Abmelden</button></form>
              </nav>
            )}
          </div>
        </header>
        {children}
      </body>
    </html>
  )
}
