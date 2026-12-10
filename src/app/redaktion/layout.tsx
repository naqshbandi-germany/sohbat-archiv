import type { Metadata } from 'next'
import Link from 'next/link'
import { SCHRIFTEN } from '@/lib/schriften'
import { aktuellerBenutzer } from '@/lib/auth'
import { abmeldenAktion } from './aktionen'
import '../globals.css'

export const metadata: Metadata = {
  title: { default: 'Redaktion · Sohbat-Archiv', template: '%s · Redaktion' },
  robots: { index: false, follow: false },
}

export default async function RedaktionLayout({ children }: LayoutProps<'/redaktion'>) {
  const b = await aktuellerBenutzer()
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
                <Link href="/redaktion">Übersicht</Link>
                {b.rolle === 'ADMIN' && <><Link href="/redaktion/sohbats">Sohbats prüfen</Link><Link href="/redaktion/schlagworte">Schlagworte</Link><Link href="/redaktion/benutzer">Benutzer</Link></>}
                <Link href="/de">Website</Link>
                <span className="wer">{b.name}{b.rolle === 'ADMIN' ? ' · Admin' : ` · ${b.sprachen.map((s) => s.toUpperCase()).join(', ')}`}</span>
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
