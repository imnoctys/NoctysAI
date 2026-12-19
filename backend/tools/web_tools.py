"""Recherche web et navigation/scraping de pages."""
from urllib.parse import parse_qs, unquote, urlparse

import httpx

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"


def _ddgs_class():
    """La bibliothèque DuckDuckGo a été renommée « ddgs » en 2025 : on essaie le nouveau nom, puis
    l'ancien. Importée ici (et pas en haut du fichier) pour qu'une bibliothèque absente ou cassée
    ne puisse jamais empêcher le serveur de démarrer."""
    try:
        from ddgs import DDGS
        return DDGS
    except Exception:
        pass
    try:
        from duckduckgo_search import DDGS
        return DDGS
    except Exception:
        return None


def parse_ddg_html(html: str, max_results: int) -> list[dict]:
    """Lit la page de résultats de la version HTML de DuckDuckGo (dernier recours, sans bibliothèque)."""
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html, "html.parser")
    results = []
    for block in soup.select("div.result"):
        link = block.select_one("a.result__a")
        if not link or not link.get("href"):
            continue
        href = link["href"]
        if "uddg=" in href:  # liens de redirection de DuckDuckGo -> vraie adresse
            href = unquote(parse_qs(urlparse(href).query).get("uddg", [href])[0])
        if href.startswith("//"):
            href = "https:" + href
        if "duckduckgo.com/y.js" in href:  # publicités
            continue
        snippet = block.select_one(".result__snippet")
        results.append({"title": link.get_text(" ", strip=True), "href": href,
                        "body": snippet.get_text(" ", strip=True) if snippet else ""})
        if len(results) >= max_results:
            break
    return results


class WebTools:
    def __init__(self):
        pass

    def web_search(self, query: str, max_results: int = 5) -> str:
        """Recherche DuckDuckGo (aucune clé API). Plusieurs méthodes, essayées dans l'ordre."""
        max_results = max(1, min(int(max_results), 20))
        errors = []
        results = []
        DDGS = _ddgs_class()
        if DDGS is not None:
            try:
                results = list(DDGS().text(query, max_results=max_results) or [])
            except Exception as e:
                errors.append(f"bibliothèque : {e}")
        if not results:
            try:
                resp = httpx.post("https://html.duckduckgo.com/html/", data={"q": query},
                                  headers={"User-Agent": UA}, timeout=20, follow_redirects=True)
                resp.raise_for_status()
                results = parse_ddg_html(resp.text, max_results)
            except Exception as e:
                errors.append(f"page HTML : {e}")
        if not results:
            return "Aucun résultat." + (f" ({' ; '.join(errors)})" if errors else "")
        lines = []
        for r in results[:max_results]:
            lines.append(f"- {r.get('title')}\n  {r.get('href') or r.get('url')}\n  {r.get('body') or ''}")
        return "\n".join(lines)

    def fetch_page(self, url: str, max_chars: int = 5000) -> str:
        """Récupère le texte brut d'une page web (requête HTTP simple)."""
        from bs4 import BeautifulSoup

        try:
            resp = httpx.get(url, timeout=20, follow_redirects=True,
                              headers={"User-Agent": "Mozilla/5.0 LocalAgent"})
            resp.raise_for_status()
        except Exception as e:
            return f"Erreur de récupération de {url} : {e}"
        soup = BeautifulSoup(resp.text, "html.parser")
        for tag in soup(["script", "style", "nav", "footer"]):
            tag.decompose()
        text = " ".join(soup.get_text(separator=" ").split())
        return text[:max_chars]

    def list_links(self, url: str, max_links: int = 40) -> str:
        """Liste les liens d'une page, pour explorer un site de proche en proche."""
        from bs4 import BeautifulSoup
        from urllib.parse import urljoin

        try:
            resp = httpx.get(url, timeout=20, follow_redirects=True,
                              headers={"User-Agent": "Mozilla/5.0 LocalAgent"})
            resp.raise_for_status()
        except Exception as e:
            return f"Erreur de récupération de {url} : {e}"
        soup = BeautifulSoup(resp.text, "html.parser")
        links = []
        seen = set()
        for a in soup.find_all("a", href=True):
            href = urljoin(url, a["href"])
            if href in seen or href.startswith("javascript:"):
                continue
            seen.add(href)
            text = " ".join(a.get_text(separator=" ").split())[:80]
            links.append(f"- {text or '(sans texte)'} -> {href}")
            if len(links) >= max_links:
                break
        return "\n".join(links) if links else "Aucun lien trouvé."

    async def browse_interact(self, url: str, actions: list[dict]) -> str:
        """
        Navigue sur une page et effectue des actions (clic, saisie de texte...).
        actions = [{"type": "click", "selector": "#btn"}, {"type": "fill", "selector": "#input", "value": "texte"}]
        Nécessite `playwright install chromium`.
        """
        from playwright.async_api import async_playwright

        log = []
        async with async_playwright() as p:
            try:
                browser = await p.chromium.launch(headless=True)
            except Exception as e:  # noqa: BLE001
                if "Executable doesn't exist" in str(e) or "playwright install" in str(e):
                    return ("Chromium (navigateur de l'IA) n'est pas encore prêt : il se télécharge en arrière-plan ou reste à "
                            "installer (Réglages → Composants → Navigateur de l'IA). Utilise web_search / web_fetch en attendant.")
                raise
            page = await browser.new_page()
            await page.goto(url, timeout=30000)
            log.append(f"Page ouverte : {url}")
            for action in actions:
                try:
                    if action["type"] == "click":
                        await page.click(action["selector"], timeout=5000)
                        log.append(f"Clic sur {action['selector']}")
                    elif action["type"] == "fill":
                        await page.fill(action["selector"], action["value"], timeout=5000)
                        log.append(f"Texte saisi dans {action['selector']}")
                    elif action["type"] == "wait":
                        await page.wait_for_timeout(action.get("ms", 1000))
                except Exception as e:
                    log.append(f"Échec de l'action {action}: {e}")
            content = await page.content()
            await browser.close()
        log.append(f"Taille finale du HTML : {len(content)} caractères")
        return "\n".join(log)
