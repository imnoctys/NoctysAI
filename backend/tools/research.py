"""
Recherche web rapide et précise, en un seul appel d'outil : research(question, queries=[...]).

Comment c'est rapide :
  - toutes les requêtes partent EN MÊME TEMPS, sur un ou plusieurs moteurs ;
  - les meilleures pages sont téléchargées EN PARALLÈLE, avec un délai maximal global : une page
    lente ne bloque jamais les autres (on garde ce qui est arrivé à temps) ;
  - tout est mis en cache (résultats 15 min, pages 1 h) : une question voisine est quasi instantanée ;
  - aucun appel au modèle pendant la recherche : le tri est fait par un algorithme classique (BM25).

Comment c'est précis :
  - les résultats des différentes requêtes et moteurs sont fusionnés (Reciprocal Rank Fusion) : une page
    trouvée par plusieurs requêtes remonte ;
  - le texte principal de chaque page est extrait (sans menus, pubs, pieds de page), PDF compris ;
  - les pages sont découpées en passages et seuls les passages qui répondent vraiment à la question sont
    gardés (BM25 + couverture des mots-clés), au plus quelques-uns par site pour croiser les sources ;
  - chaque passage est numéroté avec sa source et sa date si elle est connue : l'IA cite [n].

Moteurs : DuckDuckGo (gratuit, sans clé, par défaut), Brave Search et Tavily (clé gratuite à créer,
résultats souvent meilleurs), ou ton propre SearXNG. Réglables dans l'onglet Réglages → Recherche.
"""
import asyncio
import io
import math
import re
import time
import unicodedata
from collections import Counter
from urllib.parse import urlparse

import httpx

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"

DEPTHS = {
    #          requêtes max, résultats/requête, pages lues, passages gardés, par site, délai pages (s)
    "rapide": dict(queries=2, per_query=6, pages=4, passages=6, per_site=2, timeout=4.0),
    "auto":   dict(queries=4, per_query=8, pages=7, passages=10, per_site=3, timeout=6.0),
    "ultra":  dict(queries=7, per_query=10, pages=14, passages=18, per_site=3, timeout=10.0),
}

# Sites dont le contenu n'est pas lisible en texte (vidéos, réseaux sociaux) : on garde juste l'extrait
SKIP_FETCH = ("youtube.com", "youtu.be", "facebook.com", "instagram.com", "tiktok.com", "x.com",
              "twitter.com", "pinterest.", "linkedin.com")

STOPWORDS = set("""
le la les un une des du de d l au aux et ou mais donc or ni car que qui quoi dont ou ce cet cette ces
mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs je tu il elle on nous vous ils elles
est sont etre ete a ai as ont avoir fait faire pour par sur dans avec sans sous entre vers chez en y
ne pas plus moins tres tout tous toute toutes comment quel quelle quels quelles quand pourquoi combien
the a an and or but of to in on for with by from at as is are was were be been being it its this that
these those what which who how why when where do does did can could should would will i you he she we
they my your his her our their not no yes if then than so about into over
""".split())

MASK = "••••••••"


def fold(text: str) -> str:
    """Minuscules sans accents, pour comparer « données » et « donnees »."""
    text = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in text if not unicodedata.combining(c))


def tokenize(text: str) -> list[str]:
    return [t for t in re.findall(r"\w+", fold(text)) if (len(t) > 1 or t.isdigit()) and t not in STOPWORDS]


def domain(url: str) -> str:
    host = urlparse(url).netloc.lower()
    return host[4:] if host.startswith("www.") else host


class TTLCache:
    def __init__(self, ttl: float, max_items: int):
        self.ttl, self.max_items, self.data = ttl, max_items, {}

    def get(self, key):
        item = self.data.get(key)
        if item and time.time() - item[0] < self.ttl:
            return item[1]
        self.data.pop(key, None)
        return None

    def set(self, key, value):
        if len(self.data) >= self.max_items:
            for k in sorted(self.data, key=lambda k: self.data[k][0])[: self.max_items // 4]:
                self.data.pop(k, None)
        self.data[key] = (time.time(), value)


# ---------------------------------------------------------------------------------------------
# Extraction du texte principal d'une page
# ---------------------------------------------------------------------------------------------
BLOCK_TAGS = ["h1", "h2", "h3", "h4", "p", "li", "pre", "blockquote", "td", "th", "dd", "dt", "figcaption"]


def extract_html(html: str) -> dict:
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html, "html.parser")
    title = (soup.title.get_text(" ", strip=True) if soup.title else "")[:200]
    date = ""
    for attrs in ({"property": "article:published_time"}, {"property": "article:modified_time"},
                  {"name": "date"}, {"itemprop": "datePublished"}, {"itemprop": "dateModified"}):
        tag = soup.find("meta", attrs=attrs)
        if tag and tag.get("content"):
            date = tag["content"][:10]
            break
    if not date:
        t = soup.find("time", attrs={"datetime": True})
        if t:
            date = t["datetime"][:10]
    for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "header", "aside", "form",
                     "iframe", "button", "select", "template"]):
        tag.decompose()
    for tag in soup.select('[role="navigation"], [aria-hidden="true"], .cookie, .cookies, .advert, .ads, .newsletter'):
        tag.decompose()
    root = soup.find("article") or soup.find("main") or soup.find(attrs={"role": "main"}) or soup.body or soup
    blocks, seen = [], set()
    for el in root.find_all(BLOCK_TAGS):
        if el.find(BLOCK_TAGS):  # on garde le bloc le plus fin (évite les doublons li > p)
            continue
        text = " ".join(el.get_text(" ", strip=True).split())
        is_heading = el.name in ("h1", "h2", "h3", "h4")
        if len(text) < (3 if is_heading else 25) or text in seen:
            continue
        seen.add(text)
        blocks.append(("#" if is_heading else "") + text)
    if len(" ".join(blocks)) < 300:  # page sans balises de paragraphes : texte brut
        raw = " ".join(root.get_text(" ", strip=True).split())
        blocks = [raw[i:i + 600] for i in range(0, min(len(raw), 30000), 600)]
    return {"title": title, "date": date, "blocks": blocks}


def extract_pdf(data: bytes) -> dict:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    blocks = []
    for page in reader.pages[:25]:
        text = page.extract_text() or ""
        for para in re.split(r"\n\s*\n", text):
            para = " ".join(para.split())
            if len(para) >= 25:
                blocks.append(para)
    title = ""
    try:
        title = (reader.metadata.title or "") if reader.metadata else ""
    except Exception:
        pass
    return {"title": title, "date": "", "blocks": blocks}


def chunk_blocks(blocks: list[str], size: int = 700) -> list[str]:
    """Regroupe les paragraphes en passages d'environ `size` caractères, chacun préfixé par le
    dernier titre rencontré (le contexte « de quoi parle ce passage »)."""
    chunks, current, heading = [], "", ""
    for b in blocks:
        if b.startswith("#"):
            if current:
                chunks.append(current)
                current = ""
            heading = b[1:][:120]
            continue
        piece = b if len(b) <= size * 1.6 else b[: int(size * 1.6)]
        if current and len(current) + len(piece) > size:
            chunks.append(current)
            current = ""
        if not current and heading:
            current = f"[{heading}] "
        current += piece + " "
    if current:
        chunks.append(current)
    return [c.strip() for c in chunks if len(c.strip()) > 60]


# ---------------------------------------------------------------------------------------------
# Classement des passages (BM25 + couverture des mots-clés)
# ---------------------------------------------------------------------------------------------
def rank_passages(passages: list[dict], question: str, queries: list[str]) -> list[dict]:
    q_terms = tokenize(question)
    extra = [t for q in queries for t in tokenize(q) if t not in q_terms]
    weights = Counter({t: 1.0 for t in q_terms})
    for t in extra:
        weights[t] = max(weights[t], 0.5)  # mots des reformulations : un peu moins importants
    if not weights:
        return passages
    docs = [tokenize(p["text"]) for p in passages]
    n = len(docs) or 1
    avgdl = sum(len(d) for d in docs) / n or 1
    df = Counter(t for d in docs for t in set(d))
    k1, b = 1.4, 0.75
    numbers = {t for t in weights if t.isdigit()}
    for p, d in zip(passages, docs):
        tf = Counter(d)
        score = 0.0
        for t, w in weights.items():
            if t not in tf:
                continue
            idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
            score += w * idf * tf[t] * (k1 + 1) / (tf[t] + k1 * (1 - b + b * len(d) / avgdl))
        covered = sum(1 for t in q_terms if t in tf)
        coverage = covered / len(q_terms) if q_terms else 0
        score *= 0.6 + coverage  # un passage qui contient tous les mots de la question passe devant
        if numbers and numbers & set(tf):  # années, versions, chiffres demandés : très discriminants
            score *= 1.25
        if score > 0:
            score += p.get("source_score", 0) * 2  # légère prime aux pages bien classées par les moteurs
        p["score"] = round(score, 3)
    return sorted(passages, key=lambda p: p["score"], reverse=True)


class ResearchEngine:
    def __init__(self, settings_getter, ddgs_factory=None):
        """settings_getter() -> dict de la section « search » de la configuration (lu à chaque appel,
        pour que les réglages changés dans l'interface s'appliquent tout de suite)."""
        self.settings = settings_getter
        self.ddgs_factory = ddgs_factory
        self.search_cache = TTLCache(15 * 60, 400)
        self.page_cache = TTLCache(60 * 60, 300)
        self.dead_cache = TTLCache(10 * 60, 500)    # pages lentes/illisibles : on ne les réessaie pas tout de suite
        self.answer_cache = TTLCache(5 * 60, 100)   # même recherche dans les 5 minutes : réponse immédiate

    # ---------- moteurs ----------
    def providers(self, depth: str) -> list[str]:
        s = self.settings() or {}
        configured = []
        if s.get("brave_key"):
            configured.append("brave")
        if s.get("tavily_key"):
            configured.append("tavily")
        if s.get("searxng_url"):
            configured.append("searxng")
        choice = s.get("provider", "auto")
        if choice not in ("auto", "duckduckgo") and choice in configured:
            main = [choice]
        elif choice == "duckduckgo" or not configured:
            main = ["duckduckgo"]
        else:
            main = [configured[0]]
        if depth == "ultra":  # en mode ultra, tous les moteurs disponibles en parallèle
            return list(dict.fromkeys(main + configured + ["duckduckgo"]))
        return main

    async def _search(self, client: httpx.AsyncClient, provider: str, query: str, n: int) -> list[dict]:
        key = (provider, query, n)
        cached = self.search_cache.get(key)
        if cached is not None:
            return cached
        s = self.settings() or {}
        results = []
        if provider == "brave":
            r = await client.get("https://api.search.brave.com/res/v1/web/search",
                                 params={"q": query, "count": min(n, 20)},
                                 headers={"X-Subscription-Token": s.get("brave_key", ""), "Accept": "application/json"})
            r.raise_for_status()
            for x in (r.json().get("web") or {}).get("results", []):
                results.append({"title": x.get("title", ""), "url": x.get("url", ""), "snippet": x.get("description", ""),
                                "date": x.get("page_age", "")[:10] if x.get("page_age") else ""})
        elif provider == "tavily":
            r = await client.post("https://api.tavily.com/search",
                                  json={"query": query, "max_results": min(n, 20), "search_depth": "basic",
                                        "api_key": s.get("tavily_key", "")},
                                  headers={"Authorization": f"Bearer {s.get('tavily_key', '')}"})
            r.raise_for_status()
            for x in r.json().get("results", []):
                results.append({"title": x.get("title", ""), "url": x.get("url", ""), "snippet": x.get("content", "")[:400]})
        elif provider == "searxng":
            base = s.get("searxng_url", "").rstrip("/")
            r = await client.get(f"{base}/search", params={"q": query, "format": "json"})
            r.raise_for_status()
            for x in r.json().get("results", [])[:n]:
                results.append({"title": x.get("title", ""), "url": x.get("url", ""), "snippet": x.get("content", ""),
                                "date": (x.get("publishedDate") or "")[:10]})
        else:
            results = await self._duckduckgo(client, query, n)
        results = [x for x in results if x.get("url", "").startswith(("http://", "https://"))]
        if results:
            self.search_cache.set(key, results)
        return results

    async def _duckduckgo(self, client, query, n):
        DDGS = self.ddgs_factory() if self.ddgs_factory else None
        if DDGS is not None:
            try:
                raw = await asyncio.to_thread(lambda: list(DDGS().text(query, max_results=n) or []))
                if raw:
                    return [{"title": x.get("title", ""), "url": x.get("href") or x.get("url", ""),
                             "snippet": x.get("body", "")} for x in raw]
            except Exception:
                pass
        from tools.web_tools import parse_ddg_html
        r = await client.post("https://html.duckduckgo.com/html/", data={"q": query})
        r.raise_for_status()
        return [{"title": x["title"], "url": x["href"], "snippet": x["body"]} for x in parse_ddg_html(r.text, n)]

    # ---------- pages ----------
    async def _fetch(self, client: httpx.AsyncClient, url: str) -> dict | None:
        cached = self.page_cache.get(url)
        if cached is not None:
            return cached
        if self.dead_cache.get(url):
            return None
        page = await self._fetch_uncached(client, url)
        if page and page.get("blocks"):
            self.page_cache.set(url, page)
        else:
            self.dead_cache.set(url, True)
        return page

    async def _fetch_uncached(self, client: httpx.AsyncClient, url: str) -> dict | None:
        try:
            async with client.stream("GET", url) as r:
                if r.status_code >= 400:
                    return None
                ctype = r.headers.get("content-type", "").lower()
                data = b""
                async for part in r.aiter_bytes():
                    data += part
                    if len(data) > 3_000_000:
                        break
        except Exception:
            return None
        try:
            if "pdf" in ctype or url.lower().endswith(".pdf"):
                page = await asyncio.to_thread(extract_pdf, data)
            elif "html" in ctype or "xml" in ctype or not ctype:
                page = await asyncio.to_thread(extract_html, data.decode(r.encoding or "utf-8", errors="replace"))
            elif ctype.startswith("text/") or "json" in ctype:
                text = data.decode("utf-8", errors="replace")
                page = {"title": "", "date": "", "blocks": [text[i:i + 600] for i in range(0, min(len(text), 30000), 600)]}
            else:
                return None
        except Exception:
            return None
        return page

    # ---------- l'outil ----------
    async def research(self, question: str, queries: list | str | None = None, depth: str = "auto",
                       max_sources: int | None = None) -> str:
        t0 = time.time()
        depth = depth if depth in DEPTHS else "auto"
        cfg = dict(DEPTHS[depth])
        if max_sources:
            cfg["pages"] = max(1, min(int(max_sources), 25))
        if isinstance(queries, str):
            queries = [queries]
        qs = [q.strip() for q in ([question] + list(queries or [])) if isinstance(q, str) and q.strip()]
        qs = list(dict.fromkeys(qs))[: cfg["queries"] + 1]
        if not qs:
            return "research : donne une question."
        cache_key = (tuple(qs), depth, cfg["pages"], tuple(self.providers(depth)))
        cached = self.answer_cache.get(cache_key)
        if cached:
            return cached.replace(" en ", " (depuis le cache) en ", 1)
        providers = self.providers(depth)

        timeout = httpx.Timeout(cfg["timeout"], connect=min(4.0, cfg["timeout"]))
        limits = httpx.Limits(max_connections=32, max_keepalive_connections=16)
        async with httpx.AsyncClient(headers={"User-Agent": UA, "Accept-Language": "fr,en;q=0.8"},
                                     follow_redirects=True, timeout=timeout, limits=limits) as client:
            # 1) toutes les recherches en même temps
            jobs = [(p, q) for p in providers for q in qs]
            outs = await asyncio.gather(*(self._search(client, p, q, cfg["per_query"]) for p, q in jobs),
                                        return_exceptions=True)
            errors = [f"{p}: {o}" for (p, _), o in zip(jobs, outs) if isinstance(o, Exception)]

            # 2) fusion des classements (RRF) : une page trouvée par plusieurs requêtes/moteurs remonte
            fused: dict[str, dict] = {}
            for out in outs:
                if isinstance(out, Exception):
                    continue
                for rank, r in enumerate(out):
                    url = r["url"].split("#")[0]
                    item = fused.setdefault(url, {**r, "url": url, "rrf": 0.0, "hits": 0})
                    item["rrf"] += 1 / (60 + rank)
                    item["hits"] += 1
                    if len(r.get("snippet", "")) > len(item.get("snippet", "")):
                        item["snippet"] = r["snippet"]
            ranked = sorted(fused.values(), key=lambda x: x["rrf"], reverse=True)
            if not ranked:
                why = f" (erreurs : {' ; '.join(errors[:3])})" if errors else ""
                return f"Aucun résultat pour « {question} »{why}. Essaie d'autres mots-clés, ou en anglais."

            # 3) lecture des meilleures pages en parallèle, avec un délai global
            to_read, per_domain = [], Counter()
            for r in ranked:
                d = domain(r["url"])
                if any(s in d for s in SKIP_FETCH) or per_domain[d] >= 2:
                    continue
                per_domain[d] += 1
                to_read.append(r)
                if len(to_read) >= cfg["pages"]:
                    break
            tasks = {asyncio.create_task(self._fetch(client, r["url"])): r for r in to_read}
            # On n'attend pas les retardataires : dès que la majorité des pages est arrivée, on laisse
            # aux autres un court sursis, puis on continue sans elles (et on s'en souvient).
            done, pending = set(), set(tasks)
            hard_deadline = time.time() + cfg["timeout"] + 1.0
            soft_deadline = None
            while pending:
                now = time.time()
                limit = min(hard_deadline, soft_deadline or hard_deadline)
                if now >= limit:
                    break
                finished, pending = await asyncio.wait(pending, timeout=limit - now, return_when=asyncio.FIRST_COMPLETED)
                done |= finished
                if soft_deadline is None and len(done) >= max(1, math.ceil(len(tasks) * 0.6)):
                    soft_deadline = time.time() + min(1.2, cfg["timeout"] / 3)
            for t in pending:
                t.cancel()
                self.dead_cache.set(tasks[t]["url"], True)
            pages = []
            for t in done:
                page = t.result() if not t.exception() else None
                if page and page.get("blocks"):
                    pages.append((tasks[t], page))

        # 4) passages les plus pertinents
        top_rrf = ranked[0]["rrf"] or 1
        passages = []
        for r, page in pages:
            for text in chunk_blocks(page["blocks"])[:80]:
                passages.append({"url": r["url"], "text": text, "source_score": r["rrf"] / top_rrf})
        for r in ranked[: cfg["pages"] * 2]:  # les extraits des moteurs comptent aussi (pages non lues)
            if r.get("snippet") and len(r["snippet"]) > 40:
                passages.append({"url": r["url"], "text": r["snippet"], "source_score": r["rrf"] / top_rrf, "snippet": True})
        ranked_passages = rank_passages(passages, question, qs[1:])

        q_terms = set(tokenize(question)) | {t for q in qs[1:] for t in tokenize(q)}
        best = ranked_passages[0]["score"] if ranked_passages else 0
        chosen, per_site, seen = [], Counter(), set()
        for p in ranked_passages:
            sig = fold(p["text"])[:90]
            if sig in seen or per_site[p["url"]] >= cfg["per_site"]:
                continue
            # pertinence minimale : au moins un mot-clé, et pas trop loin derrière le meilleur passage
            if not (q_terms & set(tokenize(p["text"]))) or p["score"] < best * 0.2:
                continue
            seen.add(sig)
            per_site[p["url"]] += 1
            chosen.append(p)
            if len(chosen) >= cfg["passages"]:
                break

        # 5) mise en forme, sources numérotées
        page_info = {r["url"]: (r, page) for r, page in pages}
        numbers, sources = {}, []
        for p in chosen:
            if p["url"] not in numbers:
                numbers[p["url"]] = len(numbers) + 1
                r = fused.get(p["url"], {})
                page = page_info.get(p["url"], (None, {}))[1]
                title = (page.get("title") or r.get("title") or domain(p["url"]))[:120]
                date = page.get("date") or r.get("date") or ""
                sources.append(f"[{numbers[p['url']]}] {title} — {p['url']}" + (f" ({date})" if date else "")
                               + ("" if p["url"] in page_info else " — extrait du moteur seulement"))
        took = time.time() - t0
        lines = [f"Recherche « {question} » — {len(qs)} requête(s) sur {', '.join(providers)}, "
                 f"{len(ranked)} résultats, {len(pages)} page(s) lue(s), en {took:.1f} s (profondeur {depth}).",
                 "", "SOURCES", *sources, "", "PASSAGES LES PLUS PERTINENTS (du plus au moins pertinent)"]
        for p in chosen:
            text = p["text"] if len(p["text"]) <= 900 else p["text"][:900] + "…"
            lines.append(f"[{numbers[p['url']]}] {text}")
        others = [r for r in ranked if r["url"] not in numbers][:6]
        if others:
            lines += ["", "AUTRES RÉSULTATS (non retenus)"]
            lines += [f"- {r.get('title', '')[:90]} — {r['url']}" for r in others]
        lines += ["", "Réponds à partir de ces passages en citant les sources [n]. Si elles se contredisent, "
                      "dis-le. S'il manque l'essentiel, relance research avec d'autres requêtes (ou en anglais), "
                      "ou lis une page précise avec fetch_page."]
        result = "\n".join(lines)
        if chosen:
            self.answer_cache.set(cache_key, result)
        return result
