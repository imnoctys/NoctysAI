"""Comparateur de prix « du jour » : lit le prix SUR la page du marchand, maintenant.

Les extraits des moteurs de recherche et la mémoire du modèle donnent souvent de vieux prix. Ici chaque
prix vient de la page produit téléchargée à l'instant (données structurées schema.org que les marchands
publient pour Google : Product → Offer → price), avec l'heure de lecture et le lien. Une page qui bloque
les robots est signalée telle quelle (l'IA peut alors l'ouvrir dans le navigateur de sa VM).
"""
from __future__ import annotations

import concurrent.futures as cf
import html as htmlmod
import json
import re
import time
from urllib.parse import urlparse

import httpx

from tools.web_tools import UA, _ddgs_class

# Marchands connus (France d'abord) : cherchés en priorité, et reconnus dans les résultats
SHOPS = {
    "ldlc.com": "LDLC", "materiel.net": "Materiel.net", "topachat.com": "TopAchat", "amazon.fr": "Amazon",
    "cdiscount.com": "Cdiscount", "fnac.com": "Fnac", "darty.com": "Darty", "boulanger.com": "Boulanger",
    "rueducommerce.fr": "Rue du Commerce", "grosbill.com": "Grosbill", "cybertek.fr": "Cybertek",
    "alternate.fr": "Alternate", "pccomponentes.fr": "PcComponentes", "caseking.de": "Caseking",
    "inmac-wstore.com": "Inmac", "carrefour.fr": "Carrefour", "leclerc.com": "E.Leclerc", "auchan.fr": "Auchan",
    "backmarket.fr": "Back Market", "rakuten.com": "Rakuten", "fr.shopping.rakuten.com": "Rakuten",
    "nvidia.com": "NVIDIA (boutique)", "infomaxparis.com": "Infomax", "1fodiscount.com": "1fodiscount",
    "bestbuy.com": "Best Buy", "newegg.com": "Newegg", "amazon.com": "Amazon US", "amazon.de": "Amazon DE",
}
SKIP = ("youtube.", "reddit.", "wikipedia.", "facebook.", "twitter.", "x.com", "tiktok.", "instagram.",
        "forum", "hardware.fr", "tomshardware", "lesnumeriques.com/forum", "dealabs.com/discussions")
HEADERS = {"User-Agent": UA, "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.6",
           "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}


def _shop(url: str) -> str:
    host = (urlparse(url).hostname or "").removeprefix("www.")
    for dom, name in SHOPS.items():
        if host == dom or host.endswith("." + dom):
            return name
    return host


def _num(v) -> float | None:
    if v is None:
        return None
    s = str(v).strip().replace(" ", "").replace("\xa0", "").replace(" ", "")
    s = re.sub(r"[^\d,.\-]", "", s)
    if not s:
        return None
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".")
    try:
        f = float(s)
        return f if 0 < f < 1e7 else None
    except ValueError:
        return None


def _walk(node):
    if isinstance(node, dict):
        yield node
        for v in node.values():
            yield from _walk(v)
    elif isinstance(node, list):
        for v in node:
            yield from _walk(v)


def extract_offers(page: str) -> tuple[str, list[dict]]:
    """(titre du produit, offres trouvées) depuis les données structurées de la page."""
    title = ""
    offers: list[dict] = []
    for raw in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', page, re.S | re.I):
        try:
            data = json.loads(htmlmod.unescape(raw.strip()))
        except ValueError:
            continue
        for node in _walk(data):
            types = node.get("@type")
            types = types if isinstance(types, list) else [types]
            if "Product" in types and not title:
                title = str(node.get("name") or "")[:160]
            if any(t in ("Offer", "AggregateOffer") for t in types):
                spec = node.get("priceSpecification")
                price = _num(node.get("price") or node.get("lowPrice")
                             or (spec.get("price") if isinstance(spec, dict) else None))
                if price:
                    offers.append({"price": price, "currency": str(node.get("priceCurrency") or "EUR"),
                                   "availability": str(node.get("availability") or "").rsplit("/", 1)[-1],
                                   "low": "AggregateOffer" in types, "how": "données schema.org"})
    if not offers:
        metas = {
            "price": r'(?:property|itemprop|name)=["\'](?:product:price:amount|og:price:amount|price)["\'][^>]*content=["\']([^"\']+)',
            "price2": r'content=["\']([^"\']+)["\'][^>]*(?:property|itemprop)=["\'](?:product:price:amount|og:price:amount|price)["\']',
        }
        for pat in metas.values():
            m = re.search(pat, page, re.I)
            if m and _num(m.group(1)):
                cur = re.search(r'(?:product:price:currency|og:price:currency|priceCurrency)["\'][^>]*content=["\']([A-Z]{3})', page)
                offers.append({"price": _num(m.group(1)), "currency": cur.group(1) if cur else "EUR",
                               "availability": "", "low": False, "how": "balises de prix de la page"})
                break
    if not title:
        m = re.search(r'<meta[^>]+property=["\']og:title["\'][^>]*content=["\']([^"\']+)', page, re.I) or \
            re.search(r"<title[^>]*>(.*?)</title>", page, re.S | re.I)
        title = htmlmod.unescape(re.sub(r"\s+", " ", m.group(1))).strip()[:160] if m else ""
    return title, offers


def _tokens(product: str) -> list[str]:
    """Mots qui doivent apparaître dans le titre (ex. « rtx 5080 » → 5080 obligatoire)."""
    words = [w for w in re.findall(r"[a-z0-9]+", product.lower()) if len(w) > 1]
    strong = [w for w in words if any(c.isdigit() for c in w)]
    return strong or words[:2]


def _search(query: str, n: int) -> list[str]:
    urls = []
    DDGS = _ddgs_class()
    if DDGS is not None:
        try:
            for r in DDGS().text(query, max_results=n, region="fr-fr") or []:
                u = r.get("href") or r.get("url")
                if u:
                    urls.append(u)
        except Exception:
            pass
    if not urls:
        try:
            from tools.web_tools import parse_ddg_html
            resp = httpx.post("https://html.duckduckgo.com/html/", data={"q": query, "kl": "fr-fr"},
                              headers={"User-Agent": UA}, timeout=15, follow_redirects=True)
            urls = [r["href"] for r in parse_ddg_html(resp.text, n)]
        except Exception:
            pass
    return urls


def _fetch(url: str) -> dict:
    out = {"url": url, "shop": _shop(url)}
    try:
        r = httpx.get(url, headers=HEADERS, timeout=12, follow_redirects=True)
        out["url"] = str(r.url)
        if r.status_code in (403, 429, 503) or "captcha" in r.text[:20000].lower():
            out["blocked"] = f"le site bloque les robots (HTTP {r.status_code})"
            return out
        if r.status_code >= 400:
            out["error"] = f"HTTP {r.status_code}"
            return out
        out["title"], out["offers"] = extract_offers(r.text)
    except Exception as e:  # noqa: BLE001
        out["error"] = type(e).__name__
    return out


def price_check(product: str, max_pages: int = 10, extra_urls: list[str] | None = None) -> str:
    product = (product or "").strip()
    if not product:
        return "Indique le produit à chercher (ex. « RTX 5080 »)."
    max_pages = max(3, min(int(max_pages or 10), 16))
    stamp = time.strftime("%d/%m/%Y à %H:%M")
    queries = [f"{product} prix", f"{product} acheter en stock",
               " OR ".join(f"site:{d}" for d in ("ldlc.com", "materiel.net", "topachat.com", "amazon.fr")) + f" {product}"]
    found: list[str] = list(extra_urls or [])
    for q in queries:
        found += _search(q, 10)
    seen, urls = set(), []
    for u in found:
        low = u.lower()
        if any(s in low for s in SKIP) or not low.startswith("http"):
            continue
        key = (urlparse(u).hostname or "") + urlparse(u).path
        if key in seen:
            continue
        seen.add(key)
        urls.append(u)
    # Les marchands connus d'abord
    urls.sort(key=lambda u: _shop(u) not in SHOPS.values())
    urls = urls[:max_pages]
    if not urls:
        return (f"Recherche de prix « {product} » : aucun résultat de recherche (connexion ?). "
                "Essaie fetch_page sur une page produit précise.")
    with cf.ThreadPoolExecutor(max_workers=6) as pool:
        pages = list(pool.map(_fetch, urls))

    need = _tokens(product)
    rows, blocked, other = [], [], []
    for p in pages:
        if p.get("blocked"):
            blocked.append(p)
            continue
        offers = p.get("offers") or []
        title = (p.get("title") or "").lower()
        if offers and (not need or all(t in title for t in need)):
            best = min(offers, key=lambda o: o["price"])
            rows.append({**p, **best})
        else:
            other.append(p)
    rows.sort(key=lambda r: r["price"])
    lines = [f"PRIX LUS EN DIRECT le {stamp} sur les pages des marchands (pas d'extraits de recherche) — « {product} »", ""]
    if rows:
        for r in rows:
            stock = {"InStock": "en stock", "OutOfStock": "RUPTURE", "PreOrder": "précommande", "LimitedAvailability": "stock limité",
                     "BackOrder": "sur commande", "Discontinued": "plus vendu"}.get(r.get("availability"), "dispo inconnue")
            lines.append(f"- {r['price']:.2f} {r['currency']}{' (à partir de)' if r.get('low') else ''} · {r['shop']} · {stock} · "
                         f"{(r.get('title') or '')[:90]}\n  {r['url']}  [{r['how']}]")
        lines += ["", f"Le moins cher lu à l'instant : {rows[0]['price']:.2f} {rows[0]['currency']} chez {rows[0]['shop']} "
                      f"({rows[0]['url']})."]
    else:
        lines.append("Aucun prix lisible automatiquement sur les pages trouvées.")
    if blocked:
        lines += ["", "Pages qui bloquent la lecture automatique (à ouvrir avec web_open puis web_snapshot pour lire le prix "
                      "affiché maintenant) :"] + [f"- {b['shop']} : {b['url']}" for b in blocked[:6]]
    if other:
        lines += ["", "Pages consultées sans prix du produit exact (liste, autre modèle, page sans données) :"] + \
                 [f"- {o['shop']} : {o['url']}{' (' + o['error'] + ')' if o.get('error') else ''}" for o in other[:6]]
    lines += ["", "RÈGLE : ne donne que ces prix (avec leur lien et l'heure de lecture). Vérifie que le titre correspond "
                  "exactement au produit demandé (modèle, mémoire, marque). Un prix de marketplace ou d'occasion se signale."]
    return "\n".join(lines)

