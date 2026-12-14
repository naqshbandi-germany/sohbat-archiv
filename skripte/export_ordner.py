"""Liest die Sohbat-Ordner (OneDrive\\Dokumente\\Sohbats\\JJMMTT) und schreibt eine JSON-Datei für den Import.

Aufruf:
    python skripte/export_ordner.py <Sohbats-Ordner> <ausgabe.json> [JJMMTT ...]

Pro Ordner: die freigegebenen Word-Fassungen (de/en), PDFs (im Ordner und im Unterordner „pdf“ des
Hauptordners) und SRT-Dateien. Entwürfe, Rohfassungen, Vergleiche, WhatsApp- und Vorlagen-Dateien
werden übersprungen. Den Text liest docx_lesen.py aus dem Sohbat-Skill.
"""
import hashlib
import json
import os
import re
import sys
import unicodedata

SKILL = os.path.expanduser(r'~\.claude\skills\sohbat-bearbeiten\scripts')
sys.path.insert(0, SKILL)
from docx_lesen import lesen  # noqa: E402

AUSSCHLUSS = re.compile(r'(roh|entwurf|vergleich|_wa\b|_wa\.|template|kopie|_p\.docx|_ml|-ml|_original_alt)', re.I)
MONATE = {m: i + 1 for i, m in enumerate(
    ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'])}
MONATE.update({m: i + 1 for i, m in enumerate(
    ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'])})


def slug(s):
    s = unicodedata.normalize('NFKD', s.lower()).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')


def sha(pfad):
    with open(pfad, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


def sprache_aus_name(name):
    n = name.lower()
    if re.search(r'[_-]de([_.-]|$)', n):
        return 'de'
    if re.search(r'[_-]en([_.-]|$)', n):
        return 'en'
    return None


def kopf_lesen(text):
    """Trennt Titel, Sprecher, Anlass/Datum/Ort und Hinweis vom Fließtext."""
    zeilen = text.split('\n')
    if '\n=== Kommentare im Dokument ===' in text:
        teil, kom = text.split('\n=== Kommentare im Dokument ===', 1)
        zeilen = teil.rstrip().split('\n')
        kommentare = []
        for z in kom.strip().split('\n'):
            m = re.match(r'- \[(.*?)\] zu „(.*?)“: (.*)', z)
            if m:
                kommentare.append({'autor': m.group(1), 'zitat': m.group(2), 'text': m.group(3)})
    else:
        kommentare = []
    sauber = lambda z: re.sub(r'^#+\s*', '', z).replace('**', '').strip().strip('_').strip()
    i, kopf = 0, []
    while i < len(zeilen) and len(kopf) < 6:
        z = zeilen[i]
        if not z.strip():
            i += 1
            continue
        roh = sauber(z)
        # Kopfzeilen: Überschriften oder kurze Zeilen am Anfang, bis der erste lange Absatz kommt
        if z.startswith('#') or (len(roh) < 90 and len(kopf) < 3):
            kopf.append(roh)
            i += 1
        else:
            break
    titel, sprecher, anlass, datum_text, ort, hinweis = None, None, None, None, None, []
    for k in kopf:
        if titel is None:
            titel = k
            continue
        m = re.match(r'^(?:Sohbat|Sohbet)\s+(?:von\s+|of\s+|by\s+)?(.+)$', k, re.I)
        if m and not sprecher:
            sprecher = m.group(1).strip()
            continue
        if re.search(r'20\d\d', k) and not datum_text:
            teile = [t.strip() for t in k.split(',')]
            j = next(n for n, t in enumerate(teile) if re.search(r'20\d\d', t))
            # „December 3, 2026“ ist auf zwei Teile verteilt
            if j > 0 and re.fullmatch(r'20\d\d', teile[j]) and re.search(r'\d', teile[j - 1]):
                teile[j - 1:j + 1] = [teile[j - 1] + ' ' + teile[j]]
                j -= 1
            anlass = ', '.join(teile[:j]) or None
            datum_text = teile[j]
            # Hidschri-Datum („19. Dhul-Hijjah 1447“) ist kein Ort
            ort = ', '.join(t for t in teile[j + 1:] if not re.search(r'1[34]\d\d|hijr', t, re.I)) or None
            continue
        hinweis.append(k)
    rest = '\n'.join(zeilen[i:]).strip()
    rest = re.sub(r'\n{3,}', '\n\n', rest)
    return {'titel': titel, 'sprecher': sprecher, 'anlass': anlass, 'datumText': datum_text,
            'ort': ort, 'hinweis': ' · '.join(hinweis) or None, 'text': rest, 'kommentare': kommentare}


def ordner_lesen(haupt, nummer, pdf_ordner):
    pfad = os.path.join(haupt, nummer)
    namen = sorted(os.listdir(pfad))
    docx = [n for n in namen if n.lower().endswith('.docx') and not n.startswith('~$') and not AUSSCHLUSS.search(n)]
    fassungen, dateien = {}, []
    for n in docx:
        sp = sprache_aus_name(n) or ('de' if 'de' not in fassungen else None)
        if not sp or sp in fassungen:
            continue
        # Datei eines anderen Tages (z. B. 250515 im Ordner 250523) nicht übernehmen
        ziffern = re.findall(r'\d{6,7}', n)
        if ziffern and nummer not in ziffern and ziffern[0].replace('2601', '261') != nummer:
            continue
        inhalt = kopf_lesen(lesen(os.path.join(pfad, n)))
        inhalt.update(sprache=sp, datei=n)
        fassungen[sp] = inhalt
        dateien.append({'pfad': os.path.join(pfad, n), 'art': 'DOCX', 'sprache': sp})
    # Freigegebener Text aus _arbeit (…_de_freigabe.txt, vom Sohbat-Skill vor dem Veröffentlichen geschrieben) hat
    # Vorrang: Daraus entstehen PDF, WordPress-Beitrag und Untertitel. Die Word-Datei im Ordner kann veraltet
    # sein (bei 261203 lag dort noch die Rohabschrift).
    arbeit = os.path.join(pfad, '_arbeit')
    if os.path.isdir(arbeit):
        for n in sorted(os.listdir(arbeit)):
            m = re.search(r'_(de|en)_freigabe\.txt$', n, re.I)
            if not m:
                continue
            sp = m.group(1).lower()
            with open(os.path.join(arbeit, n), encoding='utf-8-sig') as f:
                inhalt = kopf_lesen(f.read())
            inhalt.update(sprache=sp, datei=n)
            alt = fassungen.get(sp)
            if alt and alt['text'].strip() == inhalt['text'].strip():
                continue
            if alt:
                print(f'{nummer} {sp}: freigegebener Text aus _arbeit\\{n} statt {alt["datei"]}')
            fassungen[sp] = inhalt
    # Entwürfe von Claude (z. B. sohbat-261203_en_entwurf.docx) mit ihren Word-Kommentaren, für die Redaktion
    # Orte: Hauptordner, „bearbeitung“ (…_en_entwurf.docx) und „uebersetzungen“ (…_tr.docx usw. samt PDF)
    entwuerfe = []
    for unter, muster in (('', r'_(de|en|tr|fr|it|es|ar)_entwurf\.docx$'), ('bearbeitung', r'_(de|en|tr|fr|it|es|ar)_entwurf\.docx$'),
                          ('uebersetzungen', r'_(de|en|tr|fr|it|es|ar)\.docx$')):
        u = os.path.join(pfad, unter)
        if not os.path.isdir(u):
            continue
        for n in sorted(os.listdir(u)):
            if n.startswith('~$'):
                continue
            m = re.search(muster, n, re.I)
            sp = m.group(1).lower() if m else None
            if unter == 'uebersetzungen' and n.lower().endswith('.pdf'):
                ms = re.search(r'_(de|en|tr|fr|it|es|ar)_', n, re.I)
                if ms:
                    dateien.append({'pfad': os.path.join(u, n), 'art': 'PDF', 'sprache': ms.group(1).lower()})
                continue
            if not m:
                continue
            inhalt = kopf_lesen(lesen(os.path.join(u, n)))
            inhalt.update(sprache=sp, datei=n)
            entwuerfe.append(inhalt)
            dateien.append({'pfad': os.path.join(u, n), 'art': 'DOCX', 'sprache': sp})
    # PDFs: im Ordner und im Sammelordner, Nummer auch mit Tippfehler „2601002“ für 261002
    kandidaten = [os.path.join(pfad, n) for n in namen if n.lower().endswith('.pdf')]
    varianten = {nummer, nummer[:2] + '0' + nummer[2:]}
    if os.path.isdir(pdf_ordner):
        kandidaten += [os.path.join(pdf_ordner, n) for n in sorted(os.listdir(pdf_ordner))
                       if n.lower().endswith('.pdf') and any(v in n for v in varianten)]
    for k in kandidaten:
        n = os.path.basename(k)
        sp = sprache_aus_name(n)
        if not sp:
            s = slug(n)
            treffer = {l: sum(w in s for w in slug(f['titel'] or '').split('-') if len(w) > 3)
                       for l, f in fassungen.items()}
            if treffer and max(treffer.values()) > 0:
                sp = max(treffer, key=treffer.get)
        dateien.append({'pfad': k, 'art': 'PDF', 'sprache': sp})
    for n in namen:
        if n.lower().endswith('.srt'):
            dateien.append({'pfad': os.path.join(pfad, n), 'art': 'SRT', 'sprache': sprache_aus_name(n)})
    # doppelte Dateien (gleicher Inhalt) nur einmal
    gesehen, eindeutig = set(), []
    for d in dateien:
        h = sha(d['pfad'])
        if h not in gesehen:
            gesehen.add(h)
            d['sha256'] = h
            eindeutig.append(d)
    return {'nummer': nummer, 'fassungen': list(fassungen.values()), 'entwuerfe': entwuerfe, 'dateien': eindeutig,
            'youtube': youtube_finden(pfad)}


YOUTUBE = re.compile(r'(?:youtube\.com/(?:watch\?v=|embed/|shorts/|live/)|youtu\.be/)([A-Za-z0-9_-]{11})')


def youtube_finden(pfad):
    """Video-ID aus der Beschreibung (…_titel-beschreibung.md, Zeile „Video: …“) oder den WordPress-Dateien in _arbeit."""
    kandidaten = sorted(os.path.join(pfad, n) for n in os.listdir(pfad) if n.lower().endswith('.md'))
    arbeit = os.path.join(pfad, '_arbeit')
    if os.path.isdir(arbeit):
        kandidaten += sorted(os.path.join(arbeit, n) for n in os.listdir(arbeit)
                             if re.search(r'wordpress.*\.html$|\.md$', n, re.I))
    for k in kandidaten:
        try:
            with open(k, encoding='utf-8', errors='replace') as f:
                m = YOUTUBE.search(f.read())
        except OSError:
            continue
        if m:
            return m.group(1)
    return None


def main():
    haupt, ausgabe = sys.argv[1], sys.argv[2]
    auswahl = sys.argv[3:] or sorted(n for n in os.listdir(haupt) if re.fullmatch(r'\d{6}', n))
    pdf_ordner = os.path.join(haupt, 'pdf')
    daten, texte = [], {}
    for nummer in auswahl:
        s = ordner_lesen(haupt, nummer, pdf_ordner)
        if not s['fassungen'] and not s['entwuerfe']:
            print(f'{nummer}: keine Fassung gefunden, übersprungen')
            continue
        alle = s['fassungen'] or s['entwuerfe']
        de = next((f for f in alle if f['sprache'] == 'de'), alle[0])
        h = hashlib.sha256(de['text'].encode()).hexdigest()
        if h in texte:
            print(f'{nummer}: gleicher Text wie {texte[h]}, übersprungen')
            continue
        texte[h] = nummer
        daten.append(s)
        print(f"{nummer}: {', '.join(f['sprache'] for f in s['fassungen'])}"
              f"{' + Entwurf ' + ', '.join(e['sprache'] for e in s['entwuerfe']) if s['entwuerfe'] else ''} | {de['titel']} | "
              f"{de['sprecher']} | {de['anlass']} | {de['datumText']} | {de['ort']} | {len(s['dateien'])} Dateien")
    with open(ausgabe, 'w', encoding='utf-8') as f:
        json.dump(daten, f, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
