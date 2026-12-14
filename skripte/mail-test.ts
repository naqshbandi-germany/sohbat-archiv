// Spielt die Benachrichtigungen mit Testpersonen durch, ohne zu versenden (RESEND_API_KEY leer):
// npx tsx --conditions=react-server skripte/mail-test.ts [ausgabe.html]
import { writeFileSync } from 'node:fs'
import { prisma } from '../src/lib/prisma'
import { mailEinladung, mailFreigegeben, mailInhalt, mailVorgelegt, mailZugeteilt, mailZurueckgegeben } from '../src/lib/mail'
import { automatischZuteilen } from '../src/lib/zuteilung'

delete process.env.RESEND_API_KEY
async function main() {
  const p = { passwortHash: 'x', rolle: 'REDAKTEUR' as const, sprachen: ['tr'] }
  await prisma.benutzer.createMany({ data: [
    { id: 'mt_chef', email: 'chef@beispiel.test', name: 'Test-Chef', chefSprachen: ['tr'], kenntnisse: { tr: 'MUTTERSPRACHE', de: 'FLIESSEND' }, ...p },
    { id: 'mt_ue', email: 'ue@beispiel.test', name: 'Ayşe', kenntnisse: { tr: 'MUTTERSPRACHE', de: 'GUT' }, ...p },
    { id: 'mt_aus', email: 'aus@beispiel.test', name: 'Stumm', kenntnisse: { tr: 'MUTTERSPRACHE', de: 'GUT' }, benachrichtigungen: false, ...p },
  ] })
  try {
    console.log('--- automatisch zuteilen')
    const neu = await automatischZuteilen(['tr'])
    console.log(neu.map((z) => z.anId).join(', '))
    await mailZugeteilt(neu, 'mt_chef')
    const f = neu.find((z) => z.anId === 'mt_ue')!.fassungId
    console.log('--- vorgelegt'); await mailVorgelegt(f, 'mt_ue')
    console.log('--- zurückgegeben'); await mailZurueckgegeben(f, 'mt_chef')
    console.log('--- freigegeben (durch Chef)'); await mailFreigegeben(f, 'mt_chef')
    console.log('--- freigegeben (durch sich selbst, keine Mail)'); await mailFreigegeben(f, 'mt_ue')
    console.log('--- Einladung'); await mailEinladung({ email: 'neu@beispiel.test', name: 'Neue Person' }, '/redaktion/einladung/abc', 'Test-Admin')
    if (process.argv[2]) writeFileSync(process.argv[2], mailInhalt({ an: { email: 'x', name: 'Ayşe' }, betreff: 'Test', absaetze: ['Dir wurden 2 Übersetzungen zur Bearbeitung zugeteilt:', '• TR, 4. Dezember 2026: „Allah Kalplerimize Bakar“ – http://localhost:3100/redaktion/261204/tr'], knopf: { text: 'Zur Redaktion', pfad: '/redaktion' } }).html)
  } finally {
    await prisma.fassung.updateMany({ where: { zugeteiltAnId: { startsWith: 'mt_' } }, data: { zugeteiltAnId: null } })
    await prisma.benutzer.deleteMany({ where: { id: { startsWith: 'mt_' } } })
  }
}
main().finally(() => prisma.$disconnect())
