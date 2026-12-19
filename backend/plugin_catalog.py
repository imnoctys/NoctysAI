"""Plugins prêts à l'emploi du marketplace : bibliothèque standard de Python seulement, API gratuites sans clé.
Chaque plugin s'installe dans plugins/<nom>/ (manifest.json + run.py) et s'exécute dans la sandbox."""

_HTTP = '''import json, urllib.request, urllib.parse
def _get(url, headers=None):
    req = urllib.request.Request(url, headers={"User-Agent": "agent-ia", **(headers or {})})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode("utf-8", "replace")
def _json(url, headers=None):
    return json.loads(_get(url, headers))
'''

PLUGINS = [
    {"name": "meteo", "logo": "fav:open-meteo.com", "title": "Météo", "category": "Quotidien", "parameters": "ville (str), jours (int, 1 à 7)",
     "description": "Météo actuelle et prévisions d'une ville (Open-Meteo, sans clé).",
     "code": _HTTP + '''
CODES = {0: "ciel dégagé", 1: "plutôt dégagé", 2: "partiellement nuageux", 3: "couvert", 45: "brouillard", 48: "brouillard givrant",
         51: "bruine", 61: "pluie faible", 63: "pluie", 65: "forte pluie", 71: "neige faible", 73: "neige", 75: "forte neige",
         80: "averses", 81: "averses", 82: "fortes averses", 95: "orage", 96: "orage avec grêle", 99: "orage violent"}
def run(ville="Paris", jours=3):
    g = _json("https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&name=" + urllib.parse.quote(ville))
    if not g.get("results"):
        return f"Ville introuvable : {ville}"
    p = g["results"][0]
    q = urllib.parse.urlencode({"latitude": p["latitude"], "longitude": p["longitude"], "timezone": "auto",
        "current": "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max", "forecast_days": max(1, min(7, int(jours)))})
    d = _json("https://api.open-meteo.com/v1/forecast?" + q)
    c = d["current"]
    out = [f"{p['name']} ({p.get('country', '')}) : {c['temperature_2m']} °C (ressenti {c['apparent_temperature']} °C), "
           f"{CODES.get(c['weather_code'], 'temps variable')}, vent {c['wind_speed_10m']} km/h, humidité {c['relative_humidity_2m']} %"]
    dd = d["daily"]
    for i, day in enumerate(dd["time"]):
        out.append(f"{day} : {dd['temperature_2m_min'][i]} à {dd['temperature_2m_max'][i]} °C, {CODES.get(dd['weather_code'][i], '?')}, "
                   f"pluie {dd['precipitation_probability_max'][i]} %")
    return "\\n".join(out)
'''},
    {"name": "devises", "logo": "fav:frankfurter.app", "title": "Conversion de devises", "category": "Finance", "parameters": "montant (float), de (str, ex. EUR), vers (str, ex. USD)",
     "description": "Convertit un montant avec les taux de la Banque centrale européenne (Frankfurter).",
     "code": _HTTP + '''
def run(montant=1.0, de="EUR", vers="USD"):
    d = _json(f"https://api.frankfurter.app/latest?amount={float(montant)}&from={de.upper()}&to={vers.upper()}")
    rate = d["rates"].get(vers.upper())
    return f"{montant} {de.upper()} = {rate} {vers.upper()} (taux BCE du {d['date']})"
'''},
    {"name": "crypto", "logo": "fav:coingecko.com", "title": "Cours des cryptos", "category": "Finance", "parameters": "ids (str, ex. bitcoin,ethereum), devise (str)",
     "description": "Prix et variation sur 24 h (CoinGecko, sans clé).",
     "code": _HTTP + '''
def run(ids="bitcoin,ethereum", devise="eur"):
    d = _json("https://api.coingecko.com/api/v3/simple/price?include_24hr_change=true&ids=" + urllib.parse.quote(ids) + "&vs_currencies=" + devise)
    if not d:
        return "Aucune crypto trouvée (utilise les identifiants CoinGecko : bitcoin, ethereum, solana...)."
    return "\\n".join(f"{k} : {v.get(devise)} {devise.upper()} ({v.get(devise + '_24h_change', 0):+.2f} % sur 24 h)" for k, v in d.items())
'''},
    {"name": "wikipedia", "logo": "si:wikipedia", "title": "Wikipédia", "category": "Savoir", "parameters": "sujet (str), langue (str, fr par défaut)",
     "description": "Résumé d'un article Wikipédia, avec son lien.",
     "code": _HTTP + '''
def run(sujet="Intelligence artificielle", langue="fr"):
    try:
        d = _json(f"https://{langue}.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(sujet.replace(" ", "_")))
    except Exception:
        s = _json(f"https://{langue}.wikipedia.org/w/api.php?action=opensearch&limit=1&format=json&search=" + urllib.parse.quote(sujet))
        if not s[1]:
            return f"Aucun article pour « {sujet} »."
        d = _json(f"https://{langue}.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(s[1][0].replace(" ", "_")))
    return f"{d.get('title')}\\n{d.get('extract', '')}\\n{d.get('content_urls', {}).get('desktop', {}).get('page', '')}"
'''},
    {"name": "arxiv", "logo": "si:arxiv", "title": "Articles scientifiques (arXiv)", "category": "Savoir", "parameters": "sujet (str), nombre (int)",
     "description": "Les articles arXiv les plus récents sur un sujet : titre, auteurs, résumé, lien.",
     "code": _HTTP + '''
import xml.etree.ElementTree as ET
def run(sujet="large language models", nombre=5):
    x = _get("http://export.arxiv.org/api/query?sortBy=submittedDate&sortOrder=descending&max_results=" + str(int(nombre)) +
             "&search_query=all:" + urllib.parse.quote(sujet))
    ns = {"a": "http://www.w3.org/2005/Atom"}
    out = []
    for e in ET.fromstring(x).findall("a:entry", ns):
        authors = ", ".join(a.findtext("a:name", "", ns) for a in e.findall("a:author", ns)[:3])
        out.append(f"- {e.findtext('a:title', '', ns).strip()} ({e.findtext('a:published', '', ns)[:10]}, {authors})\\n  "
                   f"{e.findtext('a:summary', '', ns).strip()[:300]}...\\n  {e.findtext('a:id', '', ns)}")
    return "\\n".join(out) or "Aucun article."
'''},
    {"name": "flux_rss", "logo": "si:rss", "title": "Lecteur RSS", "category": "Veille", "parameters": "url (str), nombre (int)",
     "description": "Derniers articles d'un flux RSS ou Atom (titre, date, lien).",
     "code": _HTTP + '''
import xml.etree.ElementTree as ET
def run(url="https://www.lemonde.fr/rss/une.xml", nombre=10):
    root = ET.fromstring(_get(url))
    items = root.findall(".//item") or root.findall(".//{http://www.w3.org/2005/Atom}entry")
    out = []
    for it in items[: int(nombre)]:
        t = it.findtext("title") or it.findtext("{http://www.w3.org/2005/Atom}title") or ""
        link = it.findtext("link") or (it.find("{http://www.w3.org/2005/Atom}link").get("href") if it.find("{http://www.w3.org/2005/Atom}link") is not None else "")
        date = it.findtext("pubDate") or it.findtext("{http://www.w3.org/2005/Atom}updated") or ""
        out.append(f"- {t.strip()} ({date[:25]})\\n  {link}")
    return "\\n".join(out) or "Flux vide."
'''},
    {"name": "hackernews", "logo": "si:ycombinator", "title": "Hacker News", "category": "Veille", "parameters": "nombre (int)",
     "description": "Les sujets en tête de Hacker News, avec score et lien.",
     "code": _HTTP + '''
def run(nombre=10):
    ids = _json("https://hacker-news.firebaseio.com/v0/topstories.json")[: int(nombre)]
    out = []
    for i in ids:
        s = _json(f"https://hacker-news.firebaseio.com/v0/item/{i}.json")
        out.append(f"- {s.get('title')} ({s.get('score')} points) {s.get('url') or 'https://news.ycombinator.com/item?id=' + str(i)}")
    return "\\n".join(out)
'''},
    {"name": "github_depot", "logo": "si:github", "title": "Statistiques GitHub", "category": "Développement", "parameters": "depot (str, propriétaire/nom)",
     "description": "Étoiles, forks, langage, dernière version et activité d'un dépôt GitHub.",
     "code": _HTTP + '''
def run(depot="ollama/ollama"):
    d = _json("https://api.github.com/repos/" + depot)
    try:
        rel = _json("https://api.github.com/repos/" + depot + "/releases/latest")
        version = f"{rel.get('tag_name')} ({rel.get('published_at', '')[:10]})"
    except Exception:
        version = "aucune"
    return (f"{d['full_name']} : {d.get('description') or ''}\\n{d['stargazers_count']} étoiles, {d['forks_count']} forks, "
            f"{d['open_issues_count']} tickets ouverts, langage {d.get('language')}, licence "
            f"{(d.get('license') or {}).get('spdx_id', '?')}\\nDernière version : {version}\\nDernier envoi : {d['pushed_at'][:10]}")
'''},
    {"name": "jours_feries", "logo": "fav:date.nager.at", "title": "Jours fériés", "category": "Quotidien", "parameters": "annee (int), pays (str, FR par défaut)",
     "description": "Jours fériés d'un pays pour une année (Nager.Date).",
     "code": _HTTP + '''
import datetime
def run(annee=0, pays="FR"):
    annee = int(annee) or datetime.date.today().year
    d = _json(f"https://date.nager.at/api/v3/PublicHolidays/{annee}/{pays.upper()}")
    return "\\n".join(f"{h['date']} : {h['localName']}" for h in d)
'''},
    {"name": "pays", "logo": "fav:restcountries.com", "title": "Fiche d'un pays", "category": "Savoir", "parameters": "nom (str)",
     "description": "Capitale, population, langues, monnaie et fuseaux d'un pays (REST Countries).",
     "code": _HTTP + '''
def run(nom="France"):
    d = _json("https://restcountries.com/v3.1/name/" + urllib.parse.quote(nom) + "?fields=name,capital,population,languages,currencies,timezones,region,area")[0]
    cur = ", ".join(f"{v.get('name')} ({k})" for k, v in (d.get("currencies") or {}).items())
    return (f"{d['name']['common']} ({d.get('region')}) : capitale {', '.join(d.get('capital', []))}, {d.get('population'):,} habitants, "
            f"{d.get('area'):,} km²\\nLangues : {', '.join((d.get('languages') or {}).values())}\\nMonnaie : {cur}\\nFuseaux : {', '.join(d.get('timezones', []))}").replace(",", " ")
'''},
    {"name": "heure_monde", "title": "Heure dans le monde", "category": "Quotidien", "parameters": "fuseaux (str, ex. Asia/Tokyo,America/New_York)",
     "description": "Heure actuelle dans plusieurs fuseaux horaires (sans internet).",
     "code": '''import datetime
from zoneinfo import ZoneInfo
def run(fuseaux="Europe/Paris,America/New_York,Asia/Tokyo"):
    now = datetime.datetime.now(datetime.timezone.utc)
    return "\\n".join(f"{z.strip()} : {now.astimezone(ZoneInfo(z.strip())).strftime('%A %d %B %H:%M')}" for z in fuseaux.split(","))
'''},
    {"name": "unites", "title": "Conversion d'unités", "category": "Outils", "parameters": "valeur (float), de (str), vers (str)",
     "description": "Longueurs, masses, volumes, vitesses, données et températures (sans internet).",
     "code": '''F = {"mm": 0.001, "cm": 0.01, "m": 1, "km": 1000, "in": 0.0254, "pouce": 0.0254, "ft": 0.3048, "pied": 0.3048, "mi": 1609.344, "mile": 1609.344,
     "mg": 1e-6, "g": 0.001, "kg": 1, "t": 1000, "lb": 0.45359237, "oz": 0.028349523,
     "ml": 0.001, "cl": 0.01, "l": 1, "gal": 3.785411784, "m3": 1000,
     "km/h": 1 / 3.6, "m/s": 1, "mph": 0.44704, "noeud": 0.514444,
     "o": 1, "ko": 1e3, "mo": 1e6, "go": 1e9, "to": 1e12, "kio": 1024, "mio": 1024 ** 2, "gio": 1024 ** 3}
def run(valeur=1.0, de="km", vers="mi"):
    de, vers, v = de.lower(), vers.lower(), float(valeur)
    t = {"c": (lambda x: x, lambda x: x), "f": (lambda x: (x - 32) * 5 / 9, lambda x: x * 9 / 5 + 32), "k": (lambda x: x - 273.15, lambda x: x + 273.15)}
    if de in t and vers in t:
        return f"{v} °{de.upper()} = {round(t[vers][1](t[de][0](v)), 4)} °{vers.upper()}"
    if de not in F or vers not in F:
        return "Unités connues : " + ", ".join(F) + ", c, f, k"
    return f"{v} {de} = {round(v * F[de] / F[vers], 6)} {vers}"
'''},
    {"name": "mot_de_passe", "title": "Mots de passe sûrs", "category": "Outils", "parameters": "longueur (int), nombre (int), symboles (bool)",
     "description": "Génère des mots de passe robustes avec le hasard cryptographique de Python.",
     "code": '''import secrets, string
def run(longueur=20, nombre=3, symboles=True):
    alpha = string.ascii_letters + string.digits + ("!@#$%&*-_=+?" if symboles else "")
    return "\\n".join("".join(secrets.choice(alpha) for _ in range(int(longueur))) for _ in range(int(nombre)))
'''},
    {"name": "dates", "title": "Calcul de dates", "category": "Outils", "parameters": "date1 (str AAAA-MM-JJ), date2 (str), ajouter_jours (int)",
     "description": "Écart entre deux dates (jours, semaines, jours ouvrés) ou date dans N jours.",
     "code": '''import datetime
def run(date1="", date2="", ajouter_jours=0):
    d1 = datetime.date.fromisoformat(date1) if date1 else datetime.date.today()
    if ajouter_jours:
        r = d1 + datetime.timedelta(days=int(ajouter_jours))
        return f"{d1} + {ajouter_jours} jours = {r} ({r.strftime('%A')})"
    d2 = datetime.date.fromisoformat(date2) if date2 else datetime.date.today()
    a, b = sorted((d1, d2))
    ouvres = sum(1 for i in range((b - a).days) if (a + datetime.timedelta(days=i)).weekday() < 5)
    n = (b - a).days
    return f"Du {a} au {b} : {n} jours ({n // 7} semaines et {n % 7} jours), {ouvres} jours ouvrés"
'''},
    {"name": "stats_texte", "title": "Statistiques d'un texte", "category": "Outils", "parameters": "texte (str)",
     "description": "Mots, phrases, caractères, temps de lecture et mots les plus fréquents.",
     "code": '''import re, collections
def run(texte=""):
    mots = re.findall(r"[\\w'-]+", texte.lower())
    phrases = [p for p in re.split(r"[.!?]+", texte) if p.strip()]
    vides = set("le la les de des du un une et en à a au aux ce ces que qui pour par sur dans est il elle on nous vous ils ne pas plus se sa son ses".split())
    top = collections.Counter(m for m in mots if m not in vides and len(m) > 2).most_common(8)
    return (f"{len(mots)} mots, {len(phrases)} phrases, {len(texte)} caractères, lecture environ {max(1, round(len(mots) / 230))} min\\n"
            "Mots fréquents : " + ", ".join(f"{m} ({n})" for m, n in top))
'''},
    {"name": "qualite_air", "logo": "fav:open-meteo.com", "title": "Qualité de l'air", "category": "Quotidien", "parameters": "ville (str)",
     "description": "Indice européen de qualité de l'air, particules fines, ozone et pollens (Open-Meteo, sans clé).",
     "code": _HTTP + '''
def run(ville="Paris"):
    g = _json("https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&name=" + urllib.parse.quote(ville))
    if not g.get("results"):
        return f"Ville introuvable : {ville}"
    p = g["results"][0]
    d = _json(f"https://air-quality-api.open-meteo.com/v1/air-quality?latitude={p['latitude']}&longitude={p['longitude']}"
              "&current=european_aqi,pm10,pm2_5,ozone,nitrogen_dioxide,grass_pollen,birch_pollen")
    c = d["current"]
    aqi = c.get("european_aqi") or 0
    label = "bon" if aqi <= 20 else "correct" if aqi <= 40 else "moyen" if aqi <= 60 else "mauvais" if aqi <= 80 else "très mauvais"
    return (f"{p['name']} : indice européen {aqi} ({label}). PM2.5 {c.get('pm2_5')} µg/m³, PM10 {c.get('pm10')} µg/m³, "
            f"ozone {c.get('ozone')} µg/m³, NO2 {c.get('nitrogen_dioxide')} µg/m³, pollens graminées {c.get('grass_pollen')}, bouleau {c.get('birch_pollen')}")
'''},
    {"name": "soleil", "logo": "fav:open-meteo.com", "title": "Lever et coucher du soleil", "category": "Quotidien", "parameters": "ville (str), date (str AAAA-MM-JJ)",
     "description": "Heures de lever, coucher, durée du jour (Open-Meteo, sans clé).",
     "code": _HTTP + '''
def run(ville="Paris", date=""):
    g = _json("https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&name=" + urllib.parse.quote(ville))
    if not g.get("results"):
        return f"Ville introuvable : {ville}"
    p = g["results"][0]
    q = f"latitude={p['latitude']}&longitude={p['longitude']}&timezone=auto&daily=sunrise,sunset,daylight_duration"
    if date:
        q += f"&start_date={date}&end_date={date}"
    else:
        q += "&forecast_days=1"
    d = _json("https://api.open-meteo.com/v1/forecast?" + q)["daily"]
    h = d["daylight_duration"][0] / 3600
    return f"{p['name']} le {d['time'][0]} : lever {d['sunrise'][0][-5:]}, coucher {d['sunset'][0][-5:]}, jour de {int(h)} h {int(h % 1 * 60):02d}"
'''},
    {"name": "seismes", "logo": "fav:usgs.gov", "title": "Séismes récents", "category": "Savoir", "parameters": "magnitude_min (float), jours (int)",
     "description": "Tremblements de terre récents dans le monde (USGS, sans clé).",
     "code": _HTTP + '''
import datetime
def run(magnitude_min=4.5, jours=1):
    feed = "day" if int(jours) <= 1 else "week" if int(jours) <= 7 else "month"
    d = _json(f"https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_{feed}.geojson")
    out = []
    for f in sorted(d["features"], key=lambda f: -(f["properties"]["mag"] or 0)):
        p = f["properties"]
        if (p["mag"] or 0) >= float(magnitude_min):
            t = datetime.datetime.fromtimestamp(p["time"] / 1000).strftime("%d/%m %H:%M")
            out.append(f"- M{p['mag']} {p['place']} ({t}) {p['url']}")
    return "\\n".join(out[:30]) or "Aucun séisme au-dessus de ce seuil."
'''},
    {"name": "livres", "logo": "si:openlibrary|fav:openlibrary.org", "title": "Recherche de livres", "category": "Savoir", "parameters": "recherche (str), nombre (int)",
     "description": "Livres par titre, auteur ou ISBN : année, éditions, sujets (Open Library, sans clé).",
     "code": _HTTP + '''
def run(recherche="Le Petit Prince", nombre=5):
    d = _json("https://openlibrary.org/search.json?limit=" + str(int(nombre)) + "&q=" + urllib.parse.quote(recherche))
    out = []
    for b in d.get("docs", []):
        out.append(f"- {b.get('title')} — {', '.join(b.get('author_name', [])[:2])} ({b.get('first_publish_year', '?')}), "
                   f"{b.get('edition_count', 0)} éditions https://openlibrary.org{b.get('key', '')}")
    return "\\n".join(out) or "Aucun livre trouvé."
'''},
    {"name": "paquet_pypi", "logo": "si:pypi", "title": "Paquet Python (PyPI)", "category": "Développement", "parameters": "nom (str)",
     "description": "Dernière version, résumé, licence, dépendances et date de sortie d'un paquet PyPI.",
     "code": _HTTP + '''
def run(nom="requests"):
    d = _json(f"https://pypi.org/pypi/{urllib.parse.quote(nom)}/json")
    i = d["info"]
    files = d.get("urls") or []
    date = files[0]["upload_time"][:10] if files else "?"
    deps = ", ".join((i.get("requires_dist") or [])[:12]) or "aucune"
    return (f"{i['name']} {i['version']} ({date}) : {i.get('summary')}\\nLicence : {i.get('license') or '?'} ; Python {i.get('requires_python') or '?'}\\n"
            f"Dépendances : {deps}\\n{i.get('project_url') or i.get('package_url')}")
'''},
    {"name": "paquet_npm", "logo": "si:npm", "title": "Paquet JavaScript (npm)", "category": "Développement", "parameters": "nom (str)",
     "description": "Dernière version, description, téléchargements hebdomadaires et dépendances d'un paquet npm.",
     "code": _HTTP + '''
def run(nom="react"):
    d = _json("https://registry.npmjs.org/" + urllib.parse.quote(nom, safe="@") + "/latest")
    try:
        dl = _json("https://api.npmjs.org/downloads/point/last-week/" + urllib.parse.quote(nom, safe="@"))["downloads"]
    except Exception:
        dl = "?"
    deps = ", ".join(list((d.get("dependencies") or {}).keys())[:15]) or "aucune"
    return f"{d['name']} {d['version']} : {d.get('description', '')}\\nTéléchargements (7 j) : {dl}\\nDépendances : {deps}\\nLicence : {d.get('license')}"
'''},
    {"name": "info_ip", "logo": "fav:ipwho.is", "title": "Infos sur une adresse IP", "category": "Outils", "parameters": "ip (str, vide = la tienne)",
     "description": "Pays, ville, fournisseur et fuseau d'une adresse IP publique (ipwho.is, sans clé).",
     "code": _HTTP + '''
def run(ip=""):
    d = _json("https://ipwho.is/" + urllib.parse.quote(ip))
    if not d.get("success", True):
        return d.get("message", "Adresse invalide.")
    c = d.get("connection", {})
    return (f"{d.get('ip')} : {d.get('city')}, {d.get('region')}, {d.get('country')} — fournisseur {c.get('isp') or c.get('org')}, "
            f"fuseau {(d.get('timezone') or {}).get('id')}")
'''},
    {"name": "nasa_photo", "logo": "si:nasa", "title": "Photo astronomique du jour (NASA)", "category": "Savoir", "parameters": "date (str AAAA-MM-JJ, vide = aujourd'hui)",
     "description": "L'image astronomique du jour de la NASA avec son explication.",
     "code": _HTTP + '''
def run(date=""):
    d = _json("https://api.nasa.gov/planetary/apod?api_key=DEMO_KEY" + (f"&date={date}" if date else ""))
    return f"{d.get('title')} ({d.get('date')})\\n{d.get('explanation')}\\n{d.get('hdurl') or d.get('url')}"
'''},
    {"name": "empreinte", "title": "Empreintes et encodages", "category": "Outils", "parameters": "texte (str), operation (str : sha256, md5, base64, base64_decode, url, uuid)",
     "description": "SHA-256, MD5, Base64, encodage d'URL ou UUID, calculés sur ton PC.",
     "code": '''import hashlib, base64, urllib.parse, uuid
def run(texte="", operation="sha256"):
    op = operation.lower()
    if op in ("sha256", "sha1", "sha512", "md5"):
        return hashlib.new(op, texte.encode()).hexdigest()
    if op == "base64":
        return base64.b64encode(texte.encode()).decode()
    if op == "base64_decode":
        return base64.b64decode(texte.encode()).decode("utf-8", "replace")
    if op == "url":
        return urllib.parse.quote(texte)
    if op == "uuid":
        return str(uuid.uuid4())
    return "Opérations : sha256, sha1, sha512, md5, base64, base64_decode, url, uuid"
'''},
    {"name": "json_outil", "title": "Valider et formater du JSON", "category": "Outils", "parameters": "texte (str)",
     "description": "Vérifie un JSON, indique l'erreur exacte (ligne, colonne) ou le renvoie bien formaté.",
     "code": '''import json
def run(texte=""):
    try:
        return json.dumps(json.loads(texte), indent=2, ensure_ascii=False)
    except json.JSONDecodeError as e:
        return f"JSON invalide : {e.msg} (ligne {e.lineno}, colonne {e.colno})"
'''},
]
