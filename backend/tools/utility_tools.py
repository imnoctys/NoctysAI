"""
Boîte à outils exacte et rapide pour l'IA : ce que les modèles de langage font mal de tête.
- calculate : calcul exact (fractions, grands nombres, fonctions math), sans exécuter de code arbitraire
- convert_units : conversions d'unités hors ligne (longueur, masse, volume, vitesse, données, temps, énergie, température…)
- currency : taux de change du jour (Banque centrale européenne, via frankfurter.app, sans clé)
- weather : météo actuelle et prévisions (Open-Meteo, sans clé)
- world_time / date_calc : heure dans une ville ou un fuseau, écarts entre dates, ajout de jours
- wikipedia : résumé d'un article Wikipédia (fr par défaut)
"""
import ast
import math
import operator
import re
import time
from datetime import date, datetime, timedelta
from fractions import Fraction

import httpx

UA = {"User-Agent": "NoctysAI/2026 (assistant local)"}

# ---------------------------------------------------------------- calculate

_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv,
        ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod, ast.Pow: operator.pow,
        ast.USub: operator.neg, ast.UAdd: operator.pos}
_FUNCS = {name: getattr(math, name) for name in (
    "sqrt", "cbrt", "exp", "log", "log10", "log2", "sin", "cos", "tan", "asin", "acos", "atan", "atan2", "sinh", "cosh",
    "tanh", "floor", "ceil", "factorial", "gcd", "lcm", "hypot", "degrees", "radians", "comb", "perm", "isqrt") if hasattr(math, name)}
_FUNCS.update({"abs": abs, "round": round, "min": min, "max": max, "sum": lambda *a: sum(a), "racine": math.sqrt,
               "ln": math.log, "moyenne": lambda *a: sum(a) / len(a), "mean": lambda *a: sum(a) / len(a)})
_CONSTS = {"pi": math.pi, "e": math.e, "tau": math.tau, "inf": math.inf}


def _eval(node, exact):
    if isinstance(node, ast.Expression):
        return _eval(node.body, exact)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        if exact and isinstance(node.value, float):
            return Fraction(str(node.value))
        return node.value
    if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
        a, b = _eval(node.left, exact), _eval(node.right, exact)
        if isinstance(node.op, ast.Pow):
            if abs(b) > 10000:
                raise ValueError("exposant trop grand")
            if isinstance(b, Fraction):
                if b.denominator == 1:
                    b = int(b)
                else:
                    a, b = float(a), float(b)
        if isinstance(node.op, ast.Div) and exact and isinstance(a, (int, Fraction)) and isinstance(b, (int, Fraction)):
            return Fraction(a) / Fraction(b)
        return _OPS[type(node.op)](a, b)
    if isinstance(node, ast.UnaryOp) and type(node.op) in _OPS:
        return _OPS[type(node.op)](_eval(node.operand, exact))
    if isinstance(node, ast.Name) and node.id in _CONSTS:
        return _CONSTS[node.id]
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _FUNCS:
        args = [_eval(a, exact) for a in node.args]
        args = [float(a) if isinstance(a, Fraction) and node.func.id not in ("abs", "min", "max", "sum", "round") else a for a in args]
        return _FUNCS[node.func.id](*args)
    raise ValueError(f"élément non autorisé : {ast.dump(node)[:60]}")


def _fmt(v) -> str:
    if isinstance(v, Fraction):
        if v.denominator == 1:
            return _fmt(int(v.numerator))
        dec = float(v)
        return f"{v.numerator}/{v.denominator} ≈ {_fmt(dec)}"
    if isinstance(v, int):
        s = f"{v:,}".replace(",", " ")
        return s if len(s) < 80 else f"{v:.6e} ({len(str(abs(v)))} chiffres)"
    if isinstance(v, float):
        if v.is_integer() and abs(v) < 1e15:
            return _fmt(int(v))
        return f"{v:.12g}".replace("e+", "e")
    return str(v)


def calculate(expression: str, exact: bool = True) -> str:
    expr = str(expression or "").strip()
    if not expr:
        return "Donne une expression, par ex. calculate('(1200*0.8 + 49.99) / 3')."
    clean = (expr.replace("×", "*").replace("÷", "/").replace("^", "**").replace("√", "sqrt")
             .replace("π", "pi").replace("−", "-"))
    clean = re.sub(r"(\d),(\d)", r"\1.\2", clean)          # virgule décimale française
    clean = re.sub(r"(?<=\d) (?=\d{3}\b)", "", clean)       # 1 200 → 1200
    # « 1299 - 15% » comme sur une calculatrice : moins 15 % de 1299 (et « + 20% » = plus 20 %)
    clean = re.sub(r"(\d+(?:\.\d+)?)\s*([+-])\s*(\d+(?:\.\d+)?)\s*%", r"(\1*(1\2\3/100))", clean)
    clean = re.sub(r"(\d+(?:\.\d+)?)\s*%", r"(\1/100)", clean)
    try:
        tree = ast.parse(clean, mode="eval")
        value = _eval(tree, exact)
    except ZeroDivisionError:
        return "Erreur : division par zéro."
    except Exception as e:
        return f"Expression impossible à calculer ({e}). Pour un calcul complexe, utilise run_python."
    return f"{expr} = {_fmt(value)}"


# ---------------------------------------------------------------- convert_units

_UNITS = {
    # longueur (m)
    "length": {"mm": 1e-3, "cm": 1e-2, "dm": 0.1, "m": 1, "km": 1e3, "in": 0.0254, "pouce": 0.0254, "ft": 0.3048, "pied": 0.3048,
               "yd": 0.9144, "mi": 1609.344, "mile": 1609.344, "nmi": 1852, "mille marin": 1852, "µm": 1e-6, "nm": 1e-9},
    # masse (kg)
    "mass": {"mg": 1e-6, "g": 1e-3, "kg": 1, "t": 1000, "tonne": 1000, "lb": 0.45359237, "livre": 0.45359237, "oz": 0.028349523125,
             "once": 0.028349523125, "st": 6.35029318, "ct": 0.0002, "carat": 0.0002},
    # volume (L)
    "volume": {"ml": 1e-3, "cl": 1e-2, "dl": 0.1, "l": 1, "hl": 100, "m3": 1000, "m³": 1000, "cm3": 1e-3, "cm³": 1e-3,
               "gal": 3.785411784, "gallon": 3.785411784, "qt": 0.946352946, "pt": 0.473176473, "cup": 0.2365882365,
               "tasse": 0.25, "floz": 0.0295735295625, "cuillère à soupe": 0.015, "cuillère à café": 0.005},
    # surface (m²)
    "area": {"mm2": 1e-6, "cm2": 1e-4, "m2": 1, "m²": 1, "km2": 1e6, "km²": 1e6, "ha": 1e4, "hectare": 1e4, "a": 100,
             "are": 100, "acre": 4046.8564224, "ft2": 0.09290304, "sqft": 0.09290304},
    # vitesse (m/s)
    "speed": {"m/s": 1, "km/h": 1 / 3.6, "kmh": 1 / 3.6, "mph": 0.44704, "kn": 0.514444, "noeud": 0.514444, "nœud": 0.514444,
              "mach": 343.0},
    # temps (s)
    "time": {"ms": 1e-3, "s": 1, "min": 60, "h": 3600, "heure": 3600, "j": 86400, "jour": 86400, "semaine": 604800,
             "mois": 2629746, "an": 31556952, "année": 31556952},
    # données (octets)
    "data": {"bit": 0.125, "o": 1, "octet": 1, "b": 1, "ko": 1e3, "kb": 1e3, "mo": 1e6, "mb": 1e6, "go": 1e9, "gb": 1e9,
             "to": 1e12, "tb": 1e12, "kio": 1024, "kib": 1024, "mio": 1024 ** 2, "mib": 1024 ** 2, "gio": 1024 ** 3,
             "gib": 1024 ** 3, "tio": 1024 ** 4, "tib": 1024 ** 4, "mbit": 125000, "gbit": 1.25e8},
    # énergie (J)
    "energy": {"j": 1, "kj": 1e3, "cal": 4.184, "kcal": 4184, "wh": 3600, "kwh": 3.6e6, "ev": 1.602176634e-19, "btu": 1055.06},
    # pression (Pa)
    "pressure": {"pa": 1, "hpa": 100, "kpa": 1e3, "bar": 1e5, "mbar": 100, "atm": 101325, "psi": 6894.757, "mmhg": 133.322},
    # puissance (W)
    "power": {"w": 1, "kw": 1e3, "mw": 1e6, "ch": 735.49875, "hp": 745.699872, "cv": 735.49875},
}
_TEMPS = {"c", "°c", "celsius", "f", "°f", "fahrenheit", "k", "kelvin"}


def _norm(u: str) -> str:
    u = str(u or "").strip().lower().replace("²", "2").replace("³", "3") if u not in ("m²", "m³", "km²", "cm³") else u
    u = {"metre": "m", "mètre": "m", "mètres": "m", "metres": "m", "kilomètre": "km", "kilometres": "km", "kilomètres": "km",
         "litre": "l", "litres": "l", "gramme": "g", "grammes": "g", "kilo": "kg", "kilos": "kg", "kilogramme": "kg",
         "seconde": "s", "secondes": "s", "minute": "min", "minutes": "min", "heures": "h", "jours": "j", "ans": "an",
         "années": "an", "pouces": "pouce", "pieds": "pied", "miles": "mi", "livres": "lb", "onces": "oz"}.get(u, u)
    return u


def _temp(v, a, b):
    a, b = a.strip("°")[0], b.strip("°")[0]
    c = v if a == "c" else (v - 32) * 5 / 9 if a == "f" else v - 273.15
    return c if b == "c" else c * 9 / 5 + 32 if b == "f" else c + 273.15


def convert_units(value, from_unit: str, to_unit: str) -> str:
    try:
        v = float(str(value).replace(",", ".").replace(" ", ""))
    except ValueError:
        return f"Valeur invalide : {value}"
    a, b = _norm(from_unit), _norm(to_unit)
    if a in _TEMPS and b in _TEMPS:
        return f"{_fmt(v)} {from_unit} = {_fmt(round(_temp(v, a, b), 4))} {to_unit}"
    for fam, table in _UNITS.items():
        if a in table and b in table:
            r = v * table[a] / table[b]
            return f"{_fmt(v)} {from_unit} = {_fmt(float(f'{r:.10g}'))} {to_unit}"
    known = ", ".join(sorted({u for t in _UNITS.values() for u in t} | {"°C", "°F", "K"}))
    return f"Conversion impossible entre « {from_unit} » et « {to_unit} » (unités incompatibles ou inconnues). Connues : {known}"


# ---------------------------------------------------------------- currency

async def currency(amount=1, from_currency: str = "EUR", to_currency: str = "USD") -> str:
    try:
        amt = float(str(amount).replace(",", ".").replace(" ", ""))
    except ValueError:
        return f"Montant invalide : {amount}"
    f, t = str(from_currency).upper()[:3], str(to_currency).upper()[:3]
    alias = {"€": "EUR", "$": "USD", "£": "GBP", "¥": "JPY"}
    f, t = alias.get(f, f), alias.get(t, t)
    if f == t:
        return f"{amt} {f} = {amt} {t}"
    try:
        async with httpx.AsyncClient(timeout=12, headers=UA) as c:
            r = await c.get("https://api.frankfurter.app/latest", params={"amount": amt, "from": f, "to": t})
            if r.status_code != 200:
                return f"Devise inconnue ou service indisponible ({r.status_code}). Codes ISO à 3 lettres : EUR, USD, GBP, CHF, JPY, CAD…"
            d = r.json()
        val = d["rates"][t]
        rate = val / amt if amt else 0
        return (f"{_fmt(amt)} {f} = {val:,.2f} {t}".replace(",", " ") + f"  (1 {f} = {rate:.4f} {t} ; taux de référence BCE du "
                f"{d.get('date')}, source frankfurter.app — les banques et cartes ajoutent souvent 1 à 3 % de frais)")
    except Exception as e:
        return f"Taux de change indisponibles pour l'instant ({type(e).__name__}). Essaie research('taux {f} {t} aujourd\\'hui')."


# ---------------------------------------------------------------- weather

_WMO = {0: "ciel dégagé", 1: "plutôt dégagé", 2: "partiellement nuageux", 3: "couvert", 45: "brouillard", 48: "brouillard givrant",
        51: "bruine légère", 53: "bruine", 55: "bruine dense", 56: "bruine verglaçante", 57: "bruine verglaçante forte",
        61: "pluie faible", 63: "pluie", 65: "forte pluie", 66: "pluie verglaçante", 67: "forte pluie verglaçante",
        71: "neige faible", 73: "neige", 75: "forte neige", 77: "grains de neige", 80: "averses faibles", 81: "averses",
        82: "averses violentes", 85: "averses de neige", 86: "fortes averses de neige", 95: "orage", 96: "orage avec grêle",
        99: "orage violent avec grêle"}


async def weather(place: str, days: int = 3) -> str:
    place = str(place or "").strip()
    if not place:
        return "Indique une ville, par ex. weather('Lyon')."
    days = max(1, min(10, int(days or 3)))
    try:
        async with httpx.AsyncClient(timeout=12, headers=UA) as c:
            g = (await c.get("https://geocoding-api.open-meteo.com/v1/search",
                             params={"name": place, "count": 1, "language": "fr", "format": "json"})).json()
            if not g.get("results"):
                return f"Lieu introuvable : {place}."
            loc = g["results"][0]
            w = (await c.get("https://api.open-meteo.com/v1/forecast", params={
                "latitude": loc["latitude"], "longitude": loc["longitude"], "timezone": "auto", "forecast_days": days,
                "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation",
                "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,sunrise,sunset",
            })).json()
    except Exception as e:
        return f"Météo indisponible pour l'instant ({type(e).__name__})."
    cur = w.get("current", {})
    name = ", ".join(x for x in (loc.get("name"), loc.get("admin1"), loc.get("country")) if x)
    lines = [f"Météo à {name} (Open-Meteo, relevé {cur.get('time', '').replace('T', ' ')} heure locale) :",
             f"- Maintenant : {cur.get('temperature_2m')} °C (ressenti {cur.get('apparent_temperature')} °C), "
             f"{_WMO.get(cur.get('weather_code'), 'temps inconnu')}, humidité {cur.get('relative_humidity_2m')} %, "
             f"vent {cur.get('wind_speed_10m')} km/h, précipitations {cur.get('precipitation')} mm"]
    d = w.get("daily", {})
    jours = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"]
    for i, day in enumerate(d.get("time", [])):
        dt = date.fromisoformat(day)
        lines.append(f"- {jours[dt.weekday()]} {dt.strftime('%d/%m')} : {_WMO.get(d['weather_code'][i], '?')}, "
                     f"{d['temperature_2m_min'][i]} → {d['temperature_2m_max'][i]} °C, pluie {d['precipitation_probability_max'][i]} % "
                     f"({d['precipitation_sum'][i]} mm), vent max {d['wind_speed_10m_max'][i]} km/h, "
                     f"soleil {d['sunrise'][i][-5:]}–{d['sunset'][i][-5:]}")
    return "\n".join(lines)


# ---------------------------------------------------------------- world_time / date_calc

_CITY_TZ = {"paris": "Europe/Paris", "london": "Europe/London", "londres": "Europe/London", "new york": "America/New_York",
            "los angeles": "America/Los_Angeles", "san francisco": "America/Los_Angeles", "tokyo": "Asia/Tokyo",
            "pekin": "Asia/Shanghai", "pékin": "Asia/Shanghai", "shanghai": "Asia/Shanghai", "sydney": "Australia/Sydney",
            "montreal": "America/Toronto", "montréal": "America/Toronto", "dubai": "Asia/Dubai", "dubaï": "Asia/Dubai",
            "moscou": "Europe/Moscow", "berlin": "Europe/Berlin", "madrid": "Europe/Madrid", "rome": "Europe/Rome",
            "seoul": "Asia/Seoul", "séoul": "Asia/Seoul", "singapour": "Asia/Singapore", "hong kong": "Asia/Hong_Kong",
            "mumbai": "Asia/Kolkata", "delhi": "Asia/Kolkata", "sao paulo": "America/Sao_Paulo", "mexico": "America/Mexico_City",
            "chicago": "America/Chicago", "dakar": "Africa/Dakar", "alger": "Africa/Algiers", "casablanca": "Africa/Casablanca",
            "tunis": "Africa/Tunis", "abidjan": "Africa/Abidjan", "reunion": "Indian/Reunion", "la réunion": "Indian/Reunion",
            "martinique": "America/Martinique", "guadeloupe": "America/Guadeloupe", "tahiti": "Pacific/Tahiti",
            "nouméa": "Pacific/Noumea", "bruxelles": "Europe/Brussels", "genève": "Europe/Zurich", "zurich": "Europe/Zurich",
            "lisbonne": "Europe/Lisbon", "utc": "UTC"}


def world_time(place: str = "Paris") -> str:
    from zoneinfo import ZoneInfo
    key = str(place or "Paris").strip()
    tzname = _CITY_TZ.get(key.lower(), key)
    try:
        tz = ZoneInfo(tzname)
    except Exception:
        return f"Fuseau inconnu : {place}. Donne une grande ville ou un fuseau IANA (ex. 'Europe/Paris', 'America/New_York')."
    now = datetime.now(tz)
    paris = datetime.now(ZoneInfo("Europe/Paris"))
    diff = (now.utcoffset() - paris.utcoffset()).total_seconds() / 3600
    jours = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
    return (f"{key} ({tzname}) : {jours[now.weekday()]} {now.strftime('%d/%m/%Y %H:%M')} (UTC{now.strftime('%z')[:3]}:{now.strftime('%z')[3:]}), "
            f"{'+' if diff >= 0 else ''}{diff:g} h par rapport à Paris.")


def date_calc(start: str = "", end: str = "", add_days: int = 0) -> str:
    def parse(s):
        s = str(s or "").strip().lower()
        if not s or s in ("aujourd'hui", "today", "maintenant"):
            return date.today()
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y"):
            try:
                return datetime.strptime(s, fmt).date()
            except ValueError:
                pass
        raise ValueError(f"date illisible : {s} (formats : 2026-12-25 ou 25/12/2026)")
    try:
        a = parse(start)
        jours = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
        out = []
        if end:
            b = parse(end)
            n = (b - a).days
            wd = sum(1 for i in range(abs(n)) if (min(a, b) + timedelta(days=i)).weekday() < 5)
            out.append(f"Du {jours[a.weekday()]} {a:%d/%m/%Y} au {jours[b.weekday()]} {b:%d/%m/%Y} : {n} jour(s) "
                       f"(≈ {n / 7:.1f} semaines, {wd} jours ouvrés hors fériés).")
        if add_days:
            c = a + timedelta(days=int(add_days))
            out.append(f"{a:%d/%m/%Y} {'+' if int(add_days) >= 0 else '−'} {abs(int(add_days))} jour(s) = {jours[c.weekday()]} {c:%d/%m/%Y}.")
        if not out:
            out.append(f"{jours[a.weekday()]} {a:%d/%m/%Y}, semaine {a.isocalendar()[1]}, jour {a.timetuple().tm_yday} de l'année.")
        return "\n".join(out)
    except ValueError as e:
        return f"Erreur : {e}"


# ---------------------------------------------------------------- wikipedia

async def wikipedia(query: str, lang: str = "fr", sentences: int = 0) -> str:
    q = str(query or "").strip()
    if not q:
        return "Donne un sujet."
    lang = re.sub(r"[^a-z]", "", str(lang or "fr").lower())[:5] or "fr"
    try:
        async with httpx.AsyncClient(timeout=12, headers=UA, follow_redirects=True) as c:
            s = (await c.get(f"https://{lang}.wikipedia.org/w/api.php", params={
                "action": "query", "list": "search", "srsearch": q, "srlimit": 3, "format": "json"})).json()
            hits = s.get("query", {}).get("search", [])
            if not hits:
                return f"Aucun article Wikipédia ({lang}) pour « {q} »."
            title = hits[0]["title"]
            r = (await c.get(f"https://{lang}.wikipedia.org/api/rest_v1/page/summary/" + title.replace(" ", "_"))).json()
    except Exception as e:
        return f"Wikipédia indisponible ({type(e).__name__})."
    text = r.get("extract") or ""
    url = (r.get("content_urls") or {}).get("desktop", {}).get("page", f"https://{lang}.wikipedia.org/wiki/{title.replace(' ', '_')}")
    others = ", ".join(h["title"] for h in hits[1:])
    return (f"# {r.get('title', title)}\n{r.get('description', '')}\n\n{text}\n\nSource : {url}"
            + (f"\nAutres articles proches : {others}" if others else "")
            + "\n(Résumé d'introduction : pour le détail, fetch_page sur l'URL.)")
