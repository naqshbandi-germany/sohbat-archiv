import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from '@/components/link'
import { Suspense } from 'react'
import { SCHRIFTEN } from '@/lib/schriften'
import { SPRACHEN, TEXTE, istSprache, richtung } from '@/lib/i18n'
import { SprachWahl } from '@/components/sprach-wahl'
import { Zaehler } from '@/components/zaehler'
import { KopfFix } from '@/components/kopf-fix'
import '../globals.css'


export function generateStaticParams() {
  return SPRACHEN.map((lang) => ({ lang }))
}

export async function generateMetadata({ params }: LayoutProps<'/[lang]'>): Promise<Metadata> {
  const { lang } = await params
  if (!istSprache(lang)) return {}
  return { title: { default: `Sohbat-Archiv · ${TEXTE[lang].archiv}`, template: '%s · Sohbat-Archiv' }, description: TEXTE[lang].titel, ...(process.env.NICHT_INDEXIEREN === '1' && { robots: { index: false, follow: false } }) }
}

export default async function Layout({ children, params }: LayoutProps<'/[lang]'>) {
  const { lang } = await params
  if (!istSprache(lang)) notFound()
  return (
    <html lang={lang} dir={richtung(lang)} className={SCHRIFTEN}>
      <body>
        <header className="top kopf">
          <div className="bar">
            <Link className="brand" href={`/${lang}`}>
              <svg viewBox="0 0 40 40" aria-hidden="true"><g fill="none" stroke="#fff" strokeWidth="2.4"><rect x="8" y="8" width="24" height="24" /><rect x="8" y="8" width="24" height="24" transform="rotate(45 20 20)" /></g><circle cx="20" cy="20" r="4" fill="#4cc3c0" /></svg>
              Sohbat-Archiv
            </Link>
            <Suspense><SprachWahl aktuell={lang} /></Suspense>
          </div>
        </header>
        {children}
        <footer className="fuss">
          <span>Sohbat-Archiv</span>
          <a href="/redaktion" rel="nofollow">{TEXTE[lang].redaktion}</a>
        </footer>
        <Zaehler lang={lang} />
        <KopfFix />
      </body>
    </html>
  )
}
