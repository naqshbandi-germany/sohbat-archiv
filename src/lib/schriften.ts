import { Amiri, Hanken_Grotesk, Literata, Noto_Naskh_Arabic } from 'next/font/google'

const grotesk = Hanken_Grotesk({ subsets: ['latin', 'latin-ext'], variable: '--f-ui' })
const literata = Literata({ subsets: ['latin', 'latin-ext'], variable: '--f-text' })
// nur für ﷺ und ﷻ (components/segen.tsx); ohne Ersatzschrift, damit Amiri keine lateinischen Zeichen übernimmt
const amiri = Amiri({ weight: '400', subsets: ['arabic'], variable: '--f-ar', preload: false, adjustFontFallback: false, fallback: [] })

// arabische Texte und Oberfläche (Naskh, gut lesbar am Bildschirm); wird nur bei arabischen Zeichen geladen
const naskh = Noto_Naskh_Arabic({ subsets: ['arabic'], weight: ['400', '600', '700'], variable: '--f-naskh', preload: false })

export const SCHRIFTEN = `${grotesk.variable} ${literata.variable} ${amiri.variable} ${naskh.variable}`
