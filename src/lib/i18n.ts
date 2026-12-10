import type { Anlass } from '@prisma/client'

export const SPRACHEN = ['de', 'en', 'tr', 'fr', 'it'] as const
export type Sprache = (typeof SPRACHEN)[number]
export const istSprache = (s: string): s is Sprache => (SPRACHEN as readonly string[]).includes(s)

// Name jeder Sprache in sich selbst (für den Umschalter)
export const EIGENNAME: Record<Sprache, string> = { de: 'Deutsch', en: 'English', tr: 'Türkçe', fr: 'Français', it: 'Italiano' }

type Texte = {
  archiv: string; titel: string; suche: string; nurTitel: string; volltext: string
  sohbats: (n: number) => string; neueste: string; aelteste: string; relevanz: string
  sprecher: string; anlass: string; ort: string; original: string; uebersetzt: string; jahr: string; schlagworte: string
  zuruecksetzen: string; keine: string; nochNicht: (l: string) => string; angezeigt: (l: string) => string
  zurueck: string; pdf: string; video: string; inArbeit: string; aehnliche: string; zitieren: string; filter: string
  sprachname: Record<Sprache, string>; anlaesse: Record<Anlass, string>; tage: string[]; monate: string[]
  minuten: string; lesesprache: string
}

const de: Texte = {
  archiv: 'Archiv', titel: 'Sohbats lesen, suchen, herunterladen', suche: 'Titel oder Text durchsuchen …',
  nurTitel: 'Nur Titel', volltext: 'Volltext', sohbats: (n) => `${n} ${n === 1 ? 'Sohbat' : 'Sohbats'}`,
  neueste: 'Neueste zuerst', aelteste: 'Älteste zuerst', relevanz: 'Beste Treffer',
  sprecher: 'Sprecher', anlass: 'Anlass', ort: 'Ort', original: 'Originalsprache', uebersetzt: 'Verfügbar auf', jahr: 'Jahr', schlagworte: 'Schlagworte',
  zuruecksetzen: 'Alle zurücksetzen', keine: 'Keine Sohbat passt zu dieser Suche.',
  nochNicht: (l) => `Noch nicht auf ${l}`, angezeigt: (l) => `angezeigt: ${l}`,
  zurueck: 'Zurück zum Archiv', pdf: 'PDF herunterladen', video: 'Video ansehen', inArbeit: 'in Arbeit',
  aehnliche: 'Ähnliche Sohbats', zitieren: 'Zitieren', filter: 'Filter',
  sprachname: { de: 'Deutsch', en: 'Englisch', tr: 'Türkisch', fr: 'Französisch', it: 'Italienisch' },
  anlaesse: { KHATM: 'Khatm', JUMA: 'Juma', EID: 'Eid', MAULID: 'Maulid', HEILIGE_NACHT: 'Heilige Nacht', DHIKR: 'Großer Dhikr', WINTERCAMP: 'Wintercamp', SOMMERCAMP: 'Sommercamp', SONSTIGES: 'Sohbat' },
  tage: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'],
  monate: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
  minuten: 'Min.', lesesprache: 'Sprache',
}

const en: Texte = {
  archiv: 'Archive', titel: 'Read, search and download sohbats', suche: 'Search titles or full text …',
  nurTitel: 'Titles only', volltext: 'Full text', sohbats: (n) => `${n} ${n === 1 ? 'sohbat' : 'sohbats'}`,
  neueste: 'Newest first', aelteste: 'Oldest first', relevanz: 'Best match',
  sprecher: 'Speaker', anlass: 'Occasion', ort: 'Place', original: 'Original language', uebersetzt: 'Available in', jahr: 'Year', schlagworte: 'Topics',
  zuruecksetzen: 'Reset all', keine: 'No sohbat matches this search.',
  nochNicht: (l) => `Not yet in ${l}`, angezeigt: (l) => `shown: ${l}`,
  zurueck: 'Back to the archive', pdf: 'Download PDF', video: 'Watch video', inArbeit: 'in progress',
  aehnliche: 'Related sohbats', zitieren: 'Cite', filter: 'Filters',
  sprachname: { de: 'German', en: 'English', tr: 'Turkish', fr: 'French', it: 'Italian' },
  anlaesse: { KHATM: 'Khatm', JUMA: 'Jumuʿa', EID: 'Eid', MAULID: 'Mawlid', HEILIGE_NACHT: 'Holy Night', DHIKR: 'Big Dhikr', WINTERCAMP: 'Winter Camp', SOMMERCAMP: 'Summer Camp', SONSTIGES: 'Sohbat' },
  tage: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  monate: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  minuten: 'min', lesesprache: 'Language',
}

const tr: Texte = {
  archiv: 'Arşiv', titel: 'Sohbetleri okuyun, arayın, indirin', suche: 'Başlık veya metin içinde ara …',
  nurTitel: 'Yalnızca başlık', volltext: 'Tam metin', sohbats: (n) => `${n} sohbet`,
  neueste: 'En yeni', aelteste: 'En eski', relevanz: 'En iyi eşleşme',
  sprecher: 'Konuşmacı', anlass: 'Vesile', ort: 'Yer', original: 'Orijinal dil', uebersetzt: 'Mevcut dil', jahr: 'Yıl', schlagworte: 'Konular',
  zuruecksetzen: 'Tümünü sıfırla', keine: 'Bu aramaya uyan sohbet yok.',
  nochNicht: (l) => `Henüz ${l} değil`, angezeigt: (l) => `gösterilen: ${l}`,
  zurueck: 'Arşive dön', pdf: 'PDF indir', video: 'Videoyu izle', inArbeit: 'hazırlanıyor',
  aehnliche: 'Benzer sohbetler', zitieren: 'Kaynak göster', filter: 'Filtre',
  sprachname: { de: 'Almanca', en: 'İngilizce', tr: 'Türkçe', fr: 'Fransızca', it: 'İtalyanca' },
  anlaesse: { KHATM: 'Hatim', JUMA: 'Cuma', EID: 'Bayram', MAULID: 'Mevlid', HEILIGE_NACHT: 'Kandil', DHIKR: 'Büyük Zikir', WINTERCAMP: 'Kış Kampı', SOMMERCAMP: 'Yaz Kampı', SONSTIGES: 'Sohbet' },
  tage: ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'],
  monate: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
  minuten: 'dk.', lesesprache: 'Dil',
}

const fr: Texte = {
  archiv: 'Archives', titel: 'Lire, chercher et télécharger les sohbats', suche: 'Chercher dans les titres ou le texte …',
  nurTitel: 'Titres seulement', volltext: 'Texte intégral', sohbats: (n) => `${n} ${n === 1 ? 'sohbat' : 'sohbats'}`,
  neueste: 'Plus récents', aelteste: 'Plus anciens', relevanz: 'Pertinence',
  sprecher: 'Orateur', anlass: 'Occasion', ort: 'Lieu', original: 'Langue originale', uebersetzt: 'Disponible en', jahr: 'Année', schlagworte: 'Thèmes',
  zuruecksetzen: 'Tout réinitialiser', keine: 'Aucun sohbat ne correspond à cette recherche.',
  nochNicht: (l) => `Pas encore en ${l}`, angezeigt: (l) => `affiché : ${l}`,
  zurueck: 'Retour aux archives', pdf: 'Télécharger le PDF', video: 'Voir la vidéo', inArbeit: 'en cours',
  aehnliche: 'Sohbats similaires', zitieren: 'Citer', filter: 'Filtres',
  sprachname: { de: 'allemand', en: 'anglais', tr: 'turc', fr: 'français', it: 'italien' },
  anlaesse: { KHATM: 'Khatm', JUMA: 'Joumouʿa', EID: 'Aïd', MAULID: 'Mawlid', HEILIGE_NACHT: 'Nuit sainte', DHIKR: 'Grand dhikr', WINTERCAMP: 'Camp d’hiver', SOMMERCAMP: 'Camp d’été', SONSTIGES: 'Sohbat' },
  tage: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'],
  monate: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  minuten: 'min', lesesprache: 'Langue',
}

const it: Texte = {
  archiv: 'Archivio', titel: 'Leggere, cercare e scaricare i sohbat', suche: 'Cerca nei titoli o nel testo …',
  nurTitel: 'Solo titoli', volltext: 'Testo completo', sohbats: (n) => `${n} sohbat`,
  neueste: 'Più recenti', aelteste: 'Meno recenti', relevanz: 'Pertinenza',
  sprecher: 'Oratore', anlass: 'Occasione', ort: 'Luogo', original: 'Lingua originale', uebersetzt: 'Disponibile in', jahr: 'Anno', schlagworte: 'Temi',
  zuruecksetzen: 'Azzera tutto', keine: 'Nessun sohbat corrisponde a questa ricerca.',
  nochNicht: (l) => `Non ancora in ${l}`, angezeigt: (l) => `mostrato: ${l}`,
  zurueck: "Torna all'archivio", pdf: 'Scarica il PDF', video: 'Guarda il video', inArbeit: 'in lavorazione',
  aehnliche: 'Sohbat simili', zitieren: 'Citare', filter: 'Filtri',
  sprachname: { de: 'tedesco', en: 'inglese', tr: 'turco', fr: 'francese', it: 'italiano' },
  anlaesse: { KHATM: 'Khatm', JUMA: 'Jumuʿa', EID: 'Eid', MAULID: 'Mawlid', HEILIGE_NACHT: 'Notte santa', DHIKR: 'Grande dhikr', WINTERCAMP: 'Campo invernale', SOMMERCAMP: 'Campo estivo', SONSTIGES: 'Sohbat' },
  tage: ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'],
  monate: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
  minuten: 'min', lesesprache: 'Lingua',
}

export const TEXTE: Record<Sprache, Texte> = { de, en, tr, fr, it }

export function datumLang(d: Date, l: Sprache) {
  const t = TEXTE[l]
  const tag = d.getUTCDate(), m = t.monate[d.getUTCMonth()], j = d.getUTCFullYear(), wt = t.tage[d.getUTCDay()]
  if (l === 'en') return `${wt}, ${m} ${tag}, ${j}`
  if (l === 'tr') return `${tag} ${m} ${j}, ${wt}`
  if (l === 'de') return `${wt}, ${tag}. ${m} ${j}`
  return `${wt} ${tag} ${m} ${j}`
}
