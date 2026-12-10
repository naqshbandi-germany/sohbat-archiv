import { Amiri, Hanken_Grotesk, Literata } from 'next/font/google'

const grotesk = Hanken_Grotesk({ subsets: ['latin', 'latin-ext'], variable: '--f-ui' })
const literata = Literata({ subsets: ['latin', 'latin-ext'], variable: '--f-text' })
// nur für ﷺ und ﷻ (components/segen.tsx); ohne Ersatzschrift, damit Amiri keine lateinischen Zeichen übernimmt
const amiri = Amiri({ weight: '400', subsets: ['arabic'], variable: '--f-ar', preload: false, adjustFontFallback: false, fallback: [] })

export const SCHRIFTEN = `${grotesk.variable} ${literata.variable} ${amiri.variable}`
