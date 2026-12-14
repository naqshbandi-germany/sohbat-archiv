"""Lädt Sohbats aus dem Sohbat-Ordner ins Online-Archiv (Upload-Schnittstelle).

Aufruf:
    python skripte/hochladen.py 261204 [261205 ...]
    python skripte/hochladen.py 261204 --ziel http://localhost:3100     (lokal testen)

Gelesen wird der Ordner <Sohbats>/JJMMTT wie beim Import (export_ordner.py): freigegebene DE/EN-Fassungen,
Entwürfe von Claude (…_xx_entwurf.docx, uebersetzungen/…_xx.docx) mit ihren Word-Kommentaren, PDFs, SRT.
Mehrfach aufrufen ist unschädlich: Vorhandenes wird aktualisiert, Dateien nur einmal gespeichert,
Arbeit der Redaktion nicht überschrieben.

Einstellungen (Umgebungsvariable oder Zeile in der .env dieses Projekts):
    UPLOAD_SCHLUESSEL   geheim, derselbe Wert wie in Vercel
    ARCHIV_URL          öffentlich, Standard https://sohbat-archiv.vercel.app
    SOHBAT_ORDNER       Standard: OneDrive\\Dokumente\\Sohbats
"""
import json
import re
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

HIER = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HIER)
from export_ordner import ordner_lesen  # noqa: E402


def einstellung(name, standard=None):
    if os.environ.get(name):
        return os.environ[name].strip()
    env = os.path.join(HIER, '..', '.env')
    if os.path.exists(env):
        with open(env, encoding='utf-8') as f:
            for z in f:
                if z.startswith(name + '='):
                    return z.split('=', 1)[1].strip().strip('"')
    return standard


def anfrage(methode, url, schluessel, daten, typ):
    req = urllib.request.Request(url, data=daten, method=methode, headers={
        'Authorization': f'Bearer {schluessel}', 'Content-Type': typ})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        bekannt = {401: 'Falscher Upload-Schlüssel.', 503: 'Upload ist im Archiv nicht eingerichtet (UPLOAD_SCHLUESSEL fehlt in Vercel).'}
        text = bekannt.get(e.code, e.reason)
        try:
            text = json.loads(e.read().decode(errors='replace')).get('fehler', text)
        except (ValueError, OSError):
            pass
        raise SystemExit(f'Fehler {e.code}: {text}')
    except urllib.error.URLError as e:
        raise SystemExit(f'Archiv nicht erreichbar ({url.split("/api")[0]}): {e.reason}')


def videodauer(video_id):
    """Dauer in Minuten von der YouTube-Seite; ohne Erfolg None (dann trägt man sie unter „Sohbats prüfen“ ein)."""
    try:
        req = urllib.request.Request(f'https://www.youtube.com/watch?v={video_id}', headers={'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'de'})
        with urllib.request.urlopen(req, timeout=20) as r:
            m = re.search(r'"lengthSeconds":"(\d+)"', r.read().decode('utf-8', errors='replace'))
        return round(int(m.group(1)) / 60) if m else None
    except (OSError, ValueError):
        return None


def main():
    args = sys.argv[1:]
    ziel = None
    if '--ziel' in args:
        i = args.index('--ziel')
        ziel = args[i + 1]
        del args[i:i + 2]
    nummern = [a for a in args if a.isdigit() and len(a) == 6]
    if not nummern:
        raise SystemExit(__doc__)
    ziel = (ziel or einstellung('ARCHIV_URL', 'https://sohbat-archiv.vercel.app')).rstrip('/')
    schluessel = einstellung('UPLOAD_SCHLUESSEL')
    if not schluessel:
        raise SystemExit('UPLOAD_SCHLUESSEL fehlt (in der .env des Archiv-Projekts eintragen).')
    haupt = einstellung('SOHBAT_ORDNER', os.path.expanduser(r'~\OneDrive\Dokumente\Sohbats'))
    for nummer in nummern:
        if not os.path.isdir(os.path.join(haupt, nummer)):
            print(f'{nummer}: Ordner nicht gefunden ({haupt})')
            continue
        o = ordner_lesen(haupt, nummer, os.path.join(haupt, 'pdf'))
        if not o['fassungen'] and not o['entwuerfe']:
            print(f'{nummer}: keine Fassung gefunden, übersprungen')
            continue
        pfade = {d['sha256']: d['pfad'] for d in o['dateien']}
        o['dateien'] = [{'name': os.path.basename(d['pfad']), 'art': d['art'], 'sprache': d['sprache'], 'sha256': d['sha256']}
                        for d in o['dateien']]
        for f in o['fassungen'] + o['entwuerfe']:
            f.pop('datei', None)
        if o.get('youtube'):
            o['dauerMinuten'] = videodauer(o['youtube'])
        r = anfrage('POST', f'{ziel}/api/upload/sohbat', schluessel, json.dumps(o, ensure_ascii=False).encode(), 'application/json')
        teile = []
        if r['freigegeben']:
            teile.append('freigegeben ' + ', '.join(r['freigegeben']))
        if r['entwuerfe']:
            teile.append('Entwurf ' + ', '.join(r['entwuerfe']))
        if r['uebersprungen']:
            teile.append('unverändert (in der Redaktion bearbeitet) ' + ', '.join(r['uebersprungen']))
        neu = 0
        for d in o['dateien']:
            if d['sha256'] not in r['fehlend']:
                continue
            with open(pfade[d['sha256']], 'rb') as f:
                inhalt = f.read()
            if len(inhalt) > 4.4 * 1024 * 1024:
                print(f'  {d["name"]}: größer als 4,4 MB, nicht hochgeladen (bitte verkleinern)')
                continue
            q = urllib.parse.urlencode({'nummer': nummer, 'name': d['name'], 'art': d['art'], 'sprache': d['sprache'] or '', 'sha256': d['sha256']})
            anfrage('PUT', f'{ziel}/api/upload/datei?{q}', schluessel, inhalt, 'application/octet-stream')
            neu += 1
        if o.get('youtube'):
            teile.append(f'Video {o["youtube"]}' + (f' ({o["dauerMinuten"]} Min.)' if o.get('dauerMinuten') else ''))
        # PDFs für freigegebene Fassungen ohne mitgeschicktes PDF erzeugt das Archiv selbst (Vorlage der Herberge)
        for sprache in anfrage('POST', f'{ziel}/api/upload/pdf', schluessel, json.dumps({'nummer': nummer}).encode(), 'application/json')['offen']:
            try:
                p = anfrage('POST', f'{ziel}/api/upload/pdf', schluessel, json.dumps({'nummer': nummer, 'sprache': sprache}).encode(), 'application/json')
                if p.get('erzeugt'):
                    teile.append(f'PDF {sprache} erzeugt ({p["kb"]} KB)')
            except SystemExit as e:
                teile.append(f'PDF {sprache} fehlt ({e})')
        print(f'{nummer}: {" · ".join(teile)} · {neu} neue Dateien · {r["zugeteilt"]} zugeteilt')
        print(f'  {ziel}/redaktion/sohbats/{nummer}')


if __name__ == '__main__':
    main()
