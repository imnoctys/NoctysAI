"""Marketplace : intégrations (Gmail, Vercel, Notion, GitHub...), serveurs MCP (registre officiel), skills (intégrés,
dépôt officiel d'Anthropic, collections GitHub), plugins (catalogue intégré + GitHub), APIs publiques
(liste public-apis de GitHub) et modèles GGUF de Hugging Face. Recherche, fiche, installation en un clic.

Sécurité : l'installation se fait toujours à partir d'une fiche que le serveur a lui-même récupérée (cache),
jamais à partir d'une commande envoyée par la page ou par l'IA. Les clés d'API demandées par un serveur MCP
sont saisies par l'utilisateur dans l'interface : l'IA ne les voit pas."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REGISTRY = "https://registry.modelcontextprotocol.io/v0/servers"
GITHUB = "https://api.github.com"
RAW = "https://raw.githubusercontent.com"
OFFICIAL_SKILLS = ("anthropics/skills", "main", "skills")
SKILL_TOPICS = ("claude-skills", "agent-skills", "claude-skill")
PLUGIN_TOPIC = "agent-ia-plugin"
SKILL_COLLECTIONS = [("obra/superpowers", "Superpowers (obra)", "Méthodes de développement éprouvées : TDD, débogage systématique, plans, revues."),
                     ("anthropics/skills", "Anthropic (tous les skills)", "Le dépôt officiel complet : documents, design, MCP, tests web...")]
PUBLIC_APIS = "https://raw.githubusercontent.com/public-apis/public-apis/master/README.md"
HF_API = "https://huggingface.co/api/models"
TEXT_EXT = {".md", ".txt", ".py", ".js", ".ts", ".sh", ".json", ".yaml", ".yml", ".html", ".css", ".xml", ".csv", ".toml", ".ps1"}
CACHE_TTL = 6 * 3600



def _safe(name: str) -> str:
    return re.sub(r"[^a-z0-9_-]+", "-", name.lower()).strip("-")[:60]


def _pretty(name: str) -> str:
    words = re.split(r"[-_ ]+", name)
    acr = {"pdf", "docx", "xlsx", "pptx", "mcp", "api", "ui", "ux", "sql", "csv", "seo", "ai"}
    out = " ".join(w.upper() if w.lower() in acr else w for w in words if w)
    return out[:1].upper() + out[1:]


class Marketplace:
    def __init__(self, mcp, skills, plugins, tool_creator, cache_path: Path, workspace: Path, catalog: list[dict],
                 integrations: list[dict] | None = None, builtin_skills: list[dict] | None = None):
        self.mcp, self.skills, self.plugins, self.tool_creator = mcp, skills, plugins, tool_creator
        self.cache_path = Path(cache_path)
        self.workspace = Path(workspace)
        self.catalog = {p["name"]: p for p in catalog}
        self.integrations = integrations or []
        self.builtin_skills = {k["name"]: k for k in (builtin_skills or [])}
        self.items: dict[str, dict] = {}       # fiches vues récemment, par id (seule source pour installer)
        self._lock = threading.Lock()
        self._cache = self._load_cache()

    # ---------- réseau ----------

    _breaker: dict = {}          # hôte -> [échecs d'affilée, coupé jusqu'à] : hors ligne, on répond tout de suite
    _pool = ThreadPoolExecutor(max_workers=10, thread_name_prefix="market")     # une source par fil
    _net = ThreadPoolExecutor(max_workers=6, thread_name_prefix="market-net")   # appels réseau internes

    def _get(self, url: str, accept: str = "application/json", timeout: int = 10) -> str:
        host = urllib.parse.urlsplit(url).hostname or ""
        b = self._breaker.get(host)
        if b and b[1] > time.time():
            raise ConnectionError(f"{host} injoignable (nouvel essai dans {int(b[1] - time.time())} s)")
        headers = {"User-Agent": "agent-ia-marketplace", "Accept": accept}
        token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
        if token and url.startswith(GITHUB):
            headers["Authorization"] = f"Bearer {token}"
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError:
            self._breaker.pop(host, None)          # le site répond (404, limite GitHub…) : pas une coupure
            raise
        except Exception:
            b = self._breaker.setdefault(host, [0, 0.0])
            b[0] += 1
            if b[0] >= 3:
                b[0], b[1] = 0, time.time() + 120
            raise
        self._breaker.pop(host, None)
        return data

    def _json(self, url: str):
        return json.loads(self._get(url))

    def _load_cache(self) -> dict:
        try:
            return json.loads(self.cache_path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _cached(self, key: str, fn, ttl: int = CACHE_TTL):
        hit = self._cache.get(key)
        if hit and time.time() - hit.get("t", 0) < ttl:
            return hit["v"]
        try:
            value = fn()
        except Exception:
            if hit:                              # hors ligne : on garde la dernière réponse connue
                return hit["v"]
            raise
        with self._lock:
            self._cache[key] = {"t": time.time(), "v": value}
            try:
                self.cache_path.parent.mkdir(parents=True, exist_ok=True)
                self.cache_path.write_text(json.dumps(self._cache, ensure_ascii=False), encoding="utf-8")
            except OSError:
                pass
        return value

    # ---------- état installé ----------

    def _installed(self) -> dict[str, set]:
        mcp = {c.get("name") for c in self.mcp.load()}
        skills = set()
        for s in self.skills.list():
            skills.add(s["folder"])
            skills.add(s["name"])
        plugins = {p.get("name") for p in self.plugins.discover() if p.get("name")}
        apis = set()
        if getattr(self, "connectors", None):
            apis = {c.get("name") for c in self.connectors.load()}
        return {"mcp": mcp, "integration": mcp, "skill": skills, "plugin": plugins, "api": apis}

    def _mark(self, items: list[dict]) -> list[dict]:
        inst = self._installed()
        for it in items:
            it["installed"] = it["install_name"] in inst.get(it["kind"], set()) and not it.get("builtin")
            self.items[it["id"]] = it
        return items

    # ---------- MCP ----------

    def _mcp_item(self, srv: dict) -> dict | None:
        """Convertit une fiche du registre (format imbriqué « server » récent, ou format plat ancien)."""
        s = srv.get("server", srv)
        name = s.get("name", "")
        packages = s.get("packages") or []
        remotes = s.get("remotes") or []
        pkg = None
        for want in ("npm", "pypi", "oci"):
            pkg = next((p for p in packages if (p.get("registryType") or p.get("registry_type") or p.get("registry_name")) == want), None)
            if pkg:
                break
        env = []
        launch = None
        if pkg:
            kind = pkg.get("registryType") or pkg.get("registry_type") or pkg.get("registry_name")
            for e in pkg.get("environmentVariables") or pkg.get("environment_variables") or []:
                env.append({"name": e.get("name", ""), "description": e.get("description", ""),
                            "required": bool(e.get("isRequired", e.get("is_required", False))),
                            "secret": bool(e.get("isSecret", e.get("is_secret", False))),
                            "default": e.get("default") or e.get("value") or ""})
            args = []
            for a in pkg.get("packageArguments") or pkg.get("package_arguments") or []:
                if a.get("type") == "positional" and (a.get("value") or a.get("default")):
                    args.append(str(a.get("value") or a.get("default")))
                elif a.get("type") == "named" and a.get("name") and (a.get("value") or a.get("default")):
                    args += [a["name"], str(a.get("value") or a.get("default"))]
            launch = {"kind": kind, "id": pkg.get("identifier") or pkg.get("name", ""), "version": pkg.get("version", ""), "args": args}
        elif remotes:
            r = remotes[0]
            launch = {"kind": "remote", "url": r.get("url", ""), "transport": r.get("type") or r.get("transport_type", "")}
            for h in r.get("headers") or []:
                env.append({"name": re.sub(r"[^A-Z0-9_]", "_", h.get("name", "").upper()), "header": h.get("name", ""),
                            "description": h.get("description", ""), "required": bool(h.get("isRequired")),
                            "secret": bool(h.get("isSecret", True)), "default": ""})
        if not name or not launch:
            return None
        short = _safe(name.split("/")[-1])
        repo = (s.get("repository") or {}).get("url", "")
        owner = re.match(r"https://github\.com/([A-Za-z0-9-]+)", repo or "")
        site = re.match(r"https?://([^/]+)", s.get("websiteUrl") or "")
        logo = "|".join(x for x in (f"gh:{owner.group(1).lower()}" if owner else "", f"fav:{site.group(1).lower()}" if site else "") if x)
        return {"id": f"mcp:{name}", "kind": "mcp", "source": "Registre MCP officiel", "name": name,
                "title": s.get("title") or name.split("/")[-1], "description": s.get("description", ""),
                "version": s.get("version", ""), "url": s.get("websiteUrl") or repo, "launch": launch, "env": env,
                "install_name": short, "category": "MCP", "logo": logo,
                "note": "Serveur distant relié par mcp-remote" if launch["kind"] == "remote" else ""}

    def search_mcp(self, query: str, limit: int = 30) -> list[dict]:
        q = query.strip()
        params = {"search": q, "limit": min(100, limit * 3)} if q else {"limit": 60}
        url = f"{REGISTRY}?{urllib.parse.urlencode(params)}"
        data = self._cached("mcp:" + q.lower(), lambda: self._json(url), ttl=3600)
        seen, out = set(), []
        for srv in data.get("servers", []):
            meta = (srv.get("_meta") or {}).get("io.modelcontextprotocol.registry/official") or {}
            if meta.get("isLatest") is False or meta.get("status") == "deleted":
                continue
            it = self._mcp_item(srv)
            if it and it["name"] not in seen:
                seen.add(it["name"])
                out.append(it)
        return out[:limit]

    def _uvx(self) -> str:
        found = shutil.which("uvx")
        if found:
            return found
        scripts = Path(sys.executable).parent
        for cand in (scripts / "uvx.exe", scripts / "uvx"):
            if cand.exists():
                return str(cand)
        # uv s'installe dans le venv de l'agent (quelques Mo) : il lance les serveurs MCP Python sans rien polluer
        subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "uv"], check=True, timeout=600,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        for cand in (scripts / "uvx.exe", scripts / "uvx"):
            if cand.exists():
                return str(cand)
        return "uvx"

    def _mcp_config(self, it: dict, env_values: dict) -> dict:
        L = it["launch"]
        env, missing, extra_args, subst = {}, [], [], {}
        for e in it.get("env", []):
            v = str(env_values.get(e["name"], "") or e.get("default", "")).strip()
            if not v and e.get("required"):
                missing.append(e["name"])
            if not v:
                continue
            if e.get("format"):
                v = e["format"].replace("{}", v)
            subst[e["name"]] = v
            if "arg" in e:                                   # passé en argument de la commande
                extra_args += ([e["arg"], v] if e["arg"] else [v])
            elif "{" + e["name"] + "}" in L.get("url", ""):  # fait partie de l'adresse distante
                continue
            else:
                env[e["name"]] = v
        if missing:
            raise ValueError("À renseigner dans l'interface (Extensions → Marketplace) : " + ", ".join(missing))
        extra = [a.replace("{workspace}", str(self.workspace)) for a in L.get("args", [])] + extra_args
        cfg_extra = {}
        if L["kind"] in ("npm", "remote") and not shutil.which("npx") and not shutil.which("npx.cmd"):
            raise ValueError("Node.js est nécessaire (npx introuvable). Relance Setup-NoctysAI avec l'option « Serveurs MCP ».")
        if L["kind"] == "npm":
            spec = L["id"] + (f"@{L['version']}" if L.get("version") else "")
            cmd, args = "npx", ["-y", spec] + extra
        elif L["kind"] == "pypi":
            spec = L["id"] + (f"=={L['version']}" if L.get("version") else "")
            cmd, args = self._uvx(), list(L.get("pre", [])) + [spec] + extra   # pre : ["--from", "git+https://…"] pour un dépôt
        elif L["kind"] == "oci":
            if not shutil.which("docker"):
                raise ValueError("Docker est nécessaire pour ce serveur. Lance la réparation Docker puis réessaie.")
            env_flags = sum((["-e", k] for k in env), [])
            image = L["id"] + (f":{L['version']}" if L.get("version") and ":" not in L["id"].split("/")[-1] else "")
            cmd, args = "docker", ["run", "-i", "--rm"] + env_flags + [image] + extra
        elif L["kind"] == "remote":
            url = L["url"]
            for k, v in subst.items():
                url = url.replace("{" + k + "}", v.rstrip("/"))
            if "{" in url:
                raise ValueError("Adresse du serveur incomplète : remplis les champs de la fiche.")
            args = ["-y", "mcp-remote", url]
            for e in it.get("env", []):
                if e.get("header") and e["name"] in env:
                    # La valeur reste dans une variable d'environnement (pas d'espaces dans la ligne de commande)
                    args += ["--header", f"{e['header']}:${{{e['name']}}}"]
            cmd = "npx"
            cfg_extra["start_timeout"] = 300                 # le temps de se connecter dans le navigateur
        else:
            raise ValueError(f"Type de paquet non pris en charge : {L['kind']}")
        return {"name": it["install_name"], "command": cmd, "args": args, "env": env, "enabled": True,
                "description": (it.get("description") or it["title"])[:300], "logo": it.get("logo", ""),
                "source": it.get("source", ""), **cfg_extra}

    # ---------- intégrations ----------

    def search_integrations(self, query: str) -> list[dict]:
        q = query.strip().lower()
        out = []
        for x in self.integrations:
            hay = " ".join((x["id"], x["title"], x["description"], x["category"])).lower()
            if q and not all(w in hay for w in q.split()):
                continue
            out.append({"id": f"int:{x['id']}", "kind": "integration", "source": {
                "remote": "Serveur officiel", "npm": "Node.js", "pypi": "Python", "oci": "Docker", "builtin": "Intégré"}[x["launch"]["kind"]],
                "name": x["id"], "title": x["title"], "description": x["description"], "category": x["category"],
                "url": x.get("url", ""), "launch": x["launch"], "env": [dict(e) for e in x.get("env", [])],
                "install_name": x["id"], "logo": x.get("logo", ""), "note": x.get("note", ""), "oauth": bool(x.get("oauth")),
                "builtin": x["launch"]["kind"] == "builtin"})
        return out

    # ---------- APIs publiques (github.com/public-apis/public-apis) ----------

    def _public_apis(self) -> list[dict]:
        def fetch():
            text = self._get(PUBLIC_APIS, accept="text/plain", timeout=30)
            out, cat = [], ""
            for line in text.splitlines():
                m = re.match(r"^###\s+(.+)$", line)
                if m:
                    cat = m.group(1).strip()
                    continue
                m = re.match(r"^\|\s*\[([^\]]+)\]\(([^)]+)\)\s*\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|", line)
                if m and cat:
                    out.append({"name": m.group(1).strip(), "link": m.group(2).strip(), "description": m.group(3).strip(),
                                "auth": m.group(4).strip().strip("`") or "No", "https": m.group(5).strip() == "Yes",
                                "cors": m.group(6).strip(), "category": cat})
            return out
        return self._cached("public-apis", fetch, ttl=7 * 86400)

    def search_apis(self, query: str, limit: int = 60) -> list[dict]:
        apis = self._public_apis()
        q = query.strip().lower()
        if q:
            words = q.split()
            hits = [a for a in apis if all(w in (a["name"] + " " + a["description"] + " " + a["category"]).lower() for w in words)]
        else:  # sans recherche : un éventail d'APIs sans clé, quelques-unes par catégorie
            seen, hits = {}, []
            for a in apis:
                if a["auth"] == "No" and a["https"] and seen.get(a["category"], 0) < 2:
                    seen[a["category"]] = seen.get(a["category"], 0) + 1
                    hits.append(a)
        out = []
        for a in hits[:limit]:
            dom = re.match(r"https?://([^/]+)", a["link"])
            auth = {"No": "sans clé", "apiKey": "clé d'API", "OAuth": "OAuth", "X-Mashape-Key": "clé RapidAPI",
                    "User-Agent": "User-Agent"}.get(a["auth"], a["auth"])
            out.append({"id": f"api:{a['name']}|{a['link']}", "kind": "api", "source": "public-apis", "name": a["name"],
                        "title": a["name"], "description": a["description"], "category": a["category"], "url": a["link"],
                        "auth": a["auth"], "auth_label": auth, "https": a["https"], "env": [],
                        "install_name": _safe(a["name"]), "logo": f"fav:{dom.group(1).lower()}" if dom else ""})
        return out

    def api_prefill(self, it: dict) -> dict:
        dom = re.match(r"(https?://[^/]+)", it["url"])
        auth = {"No": "none", "apiKey": "query", "X-Mashape-Key": "header", "User-Agent": "none", "OAuth": "bearer"}.get(it["auth"], "bearer")
        return {"id": "public-api", "name": it["install_name"], "title": it["title"], "base_url": dom.group(1) if dom else "https://",
                "auth": auth, "auth_name": "X-RapidAPI-Key" if it["auth"] == "X-Mashape-Key" else ("api_key" if auth == "query" else ""),
                "description": f"{it['description']} (catégorie {it['category']}). Documentation : {it['url']}"}

    # ---------- skills ----------

    def _tree(self, repo: str, branch: str) -> list[str]:
        data = self._cached(f"tree:{repo}@{branch}",
                            lambda: self._json(f"{GITHUB}/repos/{repo}/git/trees/{branch}?recursive=1"))
        return [t["path"] for t in data.get("tree", []) if t.get("type") == "blob"]

    def _skill_meta(self, repo: str, branch: str, path: str) -> dict:
        def fetch():
            text = self._get(f"{RAW}/{repo}/{branch}/{path}", accept="text/plain")
            from tools.skills import parse_skill
            meta, body = parse_skill(text)
            return {"name": meta.get("name", ""), "description": meta.get("description", ""), "size": len(body)}
        return self._cached(f"skill:{repo}/{path}", fetch, ttl=24 * 3600)

    def _skill_items(self, repo: str, branch: str, source: str, stars: int | None = None, prefix: str = "") -> list[dict]:
        paths = [p for p in self._tree(repo, branch) if p.endswith("SKILL.md") and p.startswith(prefix)][:40]
        with ThreadPoolExecutor(8) as ex:
            metas = list(ex.map(lambda p: self._safe_meta(repo, branch, p), paths))
        out = []
        for p, m in zip(paths, metas):
            folder = p.rsplit("/", 1)[0] if "/" in p else repo.split("/")[1]
            name = m.get("name") or folder.split("/")[-1]
            out.append({"id": f"skill:{repo}@{branch}:{p}", "kind": "skill", "source": source, "name": name,
                        "title": _pretty(name), "description": m.get("description", ""),
                        "url": f"https://github.com/{repo}/tree/{branch}/{folder}", "repo": repo, "branch": branch,
                        "path": p, "stars": stars, "install_name": _safe(name), "category": "Skill", "env": []})
        return out

    def _safe_meta(self, repo, branch, path):
        try:
            return self._skill_meta(repo, branch, path)
        except Exception:
            return {}

    def search_skills(self, query: str, limit: int = 80) -> list[dict]:
        repo, branch, prefix = OFFICIAL_SKILLS
        q = query.strip().lower()
        match = lambda text: not q or all(w in text.lower() for w in q.split())
        out = [{"id": f"skill:builtin/{k['name']}", "kind": "skill", "source": "Intégré", "name": k["name"], "title": k["title"],
                "description": k["description"], "category": k["category"], "install_name": k["name"], "env": [],
                "url": "", "logo": k.get("logo", ""), "glyph": "✦"}
               for k in self.builtin_skills.values() if match(k["name"] + " " + k["title"] + " " + k["description"] + " " + k["category"])]
        try:
            official = self._net.submit(self._skill_items, repo, branch, "Anthropic (officiel)",
                                         prefix=prefix + "/").result(timeout=9)
            for i in official:
                i["logo"] = "lobe:claude-color|gh:anthropics"
                i["category"] = "Anthropic"
            out += [i for i in official if match(i["name"] + " " + i["description"])]
        except Exception:
            pass
        for full, title, desc in SKILL_COLLECTIONS:
            if match(full + " " + title + " " + desc):
                out.append({"id": f"skillrepo:{full}@main", "kind": "skill", "source": "Collection", "name": full.split("/")[1],
                            "title": title, "description": desc, "url": f"https://github.com/{full}", "repo": full, "branch": "main",
                            "install_name": _safe(full.split("/")[1]), "category": "Collections", "collection": True, "env": [],
                            "logo": f"gh:{full.split('/')[0]}"})
        topics = " ".join(f"topic:{t}" for t in SKILL_TOPICS[:1])
        gq = f"{query} {topics}".strip() if q else topics
        try:
            repos = self._net.submit(self._cached, "ghskills:" + q, lambda: self._json(
                f"{GITHUB}/search/repositories?{urllib.parse.urlencode({'q': gq, 'sort': 'stars', 'per_page': 15})}"),
                3600).result(timeout=8)
            known = {c[0] for c in SKILL_COLLECTIONS} | {repo}
            for r in repos.get("items", []):
                if r["full_name"] in known:
                    continue
                out.append({"id": f"skillrepo:{r['full_name']}@{r.get('default_branch', 'main')}", "kind": "skill",
                            "source": "GitHub", "name": r["name"], "title": r["name"], "description": r.get("description") or "",
                            "url": r["html_url"], "repo": r["full_name"], "branch": r.get("default_branch", "main"),
                            "stars": r.get("stargazers_count", 0), "install_name": _safe(r["name"]), "category": "Collections",
                            "collection": True, "env": [], "logo": f"gh:{r['full_name'].split('/')[0].lower()}"})
        except Exception:
            pass
        return out[:limit]

    def _install_skill_path(self, repo: str, branch: str, path: str) -> str:
        from tools.skills import parse_skill
        text = self._get(f"{RAW}/{repo}/{branch}/{path}", accept="text/plain")
        meta, body = parse_skill(text)
        folder = path.rsplit("/", 1)[0] if "/" in path else ""
        name = meta.get("name") or (folder.split("/")[-1] if folder else repo.split("/")[1])
        desc = meta.get("description") or f"Skill importé de {repo}"
        # Fichiers annexes du skill (scripts, références) : copiés à côté du SKILL.md
        extras = [p for p in self._tree(repo, branch) if folder and p.startswith(folder + "/") and p != path
                  and Path(p).suffix.lower() in TEXT_EXT][:40]
        msg = self.skills.save(name, desc, body, True)
        dest = self.skills.dir / _safe(name)
        total = 0
        copied = []
        for p in extras:
            try:
                content = self._get(f"{RAW}/{repo}/{branch}/{p}", accept="text/plain")
            except Exception:
                continue
            total += len(content)
            if total > 2_000_000:
                break
            rel = p[len(folder) + 1:]
            if ".." in rel or rel.startswith("/"):
                continue
            target = dest / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
            copied.append(rel)
        if copied:
            s = self.skills.get(_safe(name))
            note = ("\n\n---\nFichiers annexes de ce skill (dans le dossier du skill, lisibles avec read_file) :\n"
                    + "\n".join(f"- {c}" for c in copied))
            self.skills.save(s["name"], s["description"], s["body"] + note, True)
        return msg + (f" ({len(copied)} fichiers annexes)" if copied else "")

    # ---------- plugins ----------

    def search_plugins(self, query: str, limit: int = 40) -> list[dict]:
        q = query.strip().lower()
        out = [{"id": f"plugin:builtin/{p['name']}", "kind": "plugin", "source": "Catalogue intégré", "name": p["name"],
                "title": p["title"], "description": p["description"], "category": p["category"], "parameters": p["parameters"],
                "install_name": p["name"], "env": [], "url": "", "logo": p.get("logo", ""), "glyph": "▣"}
               for p in self.catalog.values() if not q or q in (p["name"] + p["title"] + p["description"] + p["category"]).lower()]
        gq = f"{query} topic:{PLUGIN_TOPIC}".strip()
        try:
            repos = self._cached("ghplugins:" + q, lambda: self._json(
                f"{GITHUB}/search/repositories?{urllib.parse.urlencode({'q': gq, 'sort': 'stars', 'per_page': 12})}"), ttl=3600)
            for r in repos.get("items", []):
                out.append({"id": f"plugin:gh/{r['full_name']}", "kind": "plugin", "source": "GitHub", "name": r["name"],
                            "title": r["name"], "description": r.get("description") or "", "url": r["html_url"],
                            "repo": r["full_name"], "stars": r.get("stargazers_count", 0), "install_name": r["name"],
                            "category": "Communauté", "env": [], "logo": f"gh:{r['full_name'].split('/')[0].lower()}"})
        except Exception:
            pass
        return out[:limit]

    # ---------- API publique ----------

    # ---------- modèles GGUF de Hugging Face (téléchargés par Ollama : hf.co/<dépôt>:<quantification>) ----------

    # Rayons de la Marketplace IA : mots ajoutés à la recherche Hugging Face
    AI_CATS = {"chat": "", "code": "coder", "vision": "vl", "roleplay": "roleplay", "raisonnement": "reasoning",
               "petits": "1b", "francais": "french", "embeddings": "embedding"}
    AI_SORTS = {"tendance": "trendingScore", "telechargements": "downloads", "aimes": "likes", "recents": "lastModified"}

    def search_models(self, query: str, uncensored: bool = False, limit: int = 30, sort: str = "telechargements",
                      cat: str = "", author: str = "") -> list[dict]:
        q = query.strip()
        extra = self.AI_CATS.get(cat, "")
        if extra and extra not in q.lower():
            q = (q + " " + extra).strip()
        if uncensored and not any(w in q.lower() for w in ("abliterated", "uncensored", "heretic")):
            q = (q + " abliterated").strip()
        params = {"search": q or "gguf", "filter": "gguf", "sort": self.AI_SORTS.get(sort, "downloads"), "direction": "-1",
                  "limit": str(max(5, min(int(limit or 30), 60))), "full": "false"}
        if author and re.fullmatch(r"[A-Za-z0-9._-]{1,60}", author):
            params["author"] = author
        data = self._cached("hf:" + json.dumps(params, sort_keys=True), lambda: self._json(f"{HF_API}?{urllib.parse.urlencode(params)}"),
                            ttl=6 * 3600)
        out = []
        for m in data if isinstance(data, list) else []:
            mid = m.get("id") or m.get("modelId", "")
            if not mid:
                continue
            pb = re.search(r"(?<![\d.])(\d{1,4}(?:\.\d)?)\s?[bB](?![a-zA-Z])", mid.split("/")[-1])
            act = re.search(r"[aA](\d{1,3}(?:\.\d)?)[bB]\b", mid.split("/")[-1])
            out.append({"id": mid, "downloads": m.get("downloads", 0), "likes": m.get("likes", 0),
                        "updated": (m.get("lastModified") or m.get("createdAt") or "")[:10],
                        "uncensored": bool(re.search(r"abliterat|uncensor|heretic", mid, re.I)),
                        "params_b": float(pb.group(1)) if pb else None, "active_b": float(act.group(1)) if act else None,
                        "url": f"https://huggingface.co/{mid}"})
        return out

    def model_files(self, repo: str) -> dict:
        if not re.fullmatch(r"[A-Za-z0-9._-]+/[A-Za-z0-9._-]+", repo):
            return {"error": "Nom de dépôt invalide."}
        data = self._cached("hffiles:" + repo, lambda: self._json(f"{HF_API}/{repo}?blobs=true"), ttl=6 * 3600)
        quants = {}
        for f in data.get("siblings", []):
            name = f.get("rfilename", "")
            if not name.lower().endswith(".gguf") or "mmproj" in name.lower():
                continue
            m = re.search(r"(IQ\d_[A-Z0-9_]+|Q\d_K_[SML]|Q\d_K|Q\d_\d|Q\d|BF16|F16|F32|MXFP4)", name, re.I)
            tag = (m.group(1).upper() if m else Path(name).stem)
            # Fichiers découpés (-00001-of-00003) : on additionne les parties
            quants.setdefault(tag, {"quant": tag, "bytes": 0, "files": 0})
            quants[tag]["bytes"] += int(f.get("size") or (f.get("lfs") or {}).get("size") or 0)
            quants[tag]["files"] += 1
        items = sorted(quants.values(), key=lambda x: x["bytes"])
        for q in items:
            q["size_gb"] = round(q["bytes"] / 1e9, 1)
            q["pull"] = f"hf.co/{repo}:{q['quant']}"
            q["split"] = q["files"] > 1
        card = data.get("cardData") or {}
        return {"repo": repo, "quants": items, "license": card.get("license", ""), "base": card.get("base_model", ""),
                "tags": [t for t in data.get("tags", []) if not t.startswith(("region:", "endpoints", "arxiv:"))][:12],
                "downloads": data.get("downloads", 0), "likes": data.get("likes", 0)}

    # ---------- API publique ----------

    KIND_LABEL = {"integration": "Intégrations", "mcp": "Registre MCP", "skill": "Skills", "plugin": "Plugins", "api": "APIs publiques"}

    def search(self, query: str = "", kind: str = "all") -> dict:
        jobs = {"integration": self.search_integrations, "mcp": self.search_mcp, "skill": self.search_skills,
                "plugin": self.search_plugins, "api": self.search_apis}
        if kind == "installed":
            kinds = ["integration", "mcp", "skill", "plugin"]
        elif kind in ("all", "", None):
            kinds = ["integration", "skill", "plugin", "mcp"] + (["api"] if query.strip() else [])
        else:
            kinds = [kind] if kind in jobs else []
        # Toutes les sources en parallèle, avec une limite de temps globale : une source lente ou hors ligne
        # ne bloque plus les autres (elle continue en fond et remplit le cache pour la prochaine recherche)
        from concurrent.futures import TimeoutError as FutTimeout
        items, errors = [], []
        futures = {k: self._pool.submit(jobs[k], query) for k in kinds}
        deadline = time.time() + 14
        for k, fut in futures.items():
            try:
                items += fut.result(timeout=max(0.2, deadline - time.time()))
            except FutTimeout:
                errors.append(f"{self.KIND_LABEL[k]} : encore en chargement, relance la recherche dans quelques secondes")
            except Exception as e:
                errors.append(f"{self.KIND_LABEL[k]} : {str(e)[:120]}")
        items = self._mark(items)
        if kind == "installed":
            seen, dedup = set(), []
            for i in items:
                if i["installed"] and (i["kind"], i["install_name"]) not in seen:
                    seen.add((i["kind"], i["install_name"]))
                    dedup.append(i)
            items = dedup
        return {"items": items, "errors": errors, "count": len(items)}

    # ---------- ajout depuis un lien (GitHub, npm, PyPI) ----------

    @staticmethod
    def parse_link(url: str) -> dict | None:
        u = (url or "").strip().strip("<>").rstrip("/")
        u = re.sub(r"\.git$", "", u)
        m = re.match(r"^(?:https?://)?(?:www\.)?github\.com/([\w.-]+)/([\w.-]+)(?:/(tree|blob)/([^/]+)(?:/(.*))?)?$", u)
        if m:
            return {"kind": "github", "repo": f"{m.group(1)}/{m.group(2)}", "ref": m.group(4) or "", "path": (m.group(5) or "").strip("/"), "blob": m.group(3) == "blob"}
        m = re.match(r"^(?:https?://)?raw\.githubusercontent\.com/([\w.-]+)/([\w.-]+)/([^/]+)/(.+)$", u)
        if m:
            return {"kind": "github", "repo": f"{m.group(1)}/{m.group(2)}", "ref": m.group(3), "path": m.group(4), "blob": True}
        m = re.match(r"^(?:https?://)?(?:www\.)?npmjs\.com/package/((?:@[\w.-]+/)?[\w.-]+)", u) or re.match(r"^(?:npx\s+(?:-y\s+)?|npm:)((?:@[\w.-]+/)?[\w.-]+)$", u)
        if m:
            return {"kind": "npm", "name": m.group(1)}
        m = re.match(r"^(?:https?://)?pypi\.org/project/([\w.-]+)", u) or re.match(r"^(?:uvx\s+|pypi:)([\w.-]+)$", u)
        if m:
            return {"kind": "pypi", "name": m.group(1)}
        m = re.match(r"^([\w.-]+)/([\w.-]+)$", u)   # « propriétaire/dépôt » tout court
        if m and "." not in m.group(1)[:1]:
            return {"kind": "github", "repo": u, "ref": "", "path": "", "blob": False}
        return None

    @staticmethod
    def _env_from_readme(readme: str) -> list[dict]:
        """Variables d'environnement citées dans le README (clés, jetons) : proposées dans le formulaire, jamais devinées."""
        names = []
        for n in re.findall(r"\b([A-Z][A-Z0-9]*_(?:API_KEY|KEY|TOKEN|SECRET|ACCESS_TOKEN|API_TOKEN|PAT))\b", readme or ""):
            if n not in names and n not in ("GITHUB_TOKEN_SECRET",):
                names.append(n)
        return [{"name": n, "required": False, "secret": True, "description": "Indiquée dans le README du projet"} for n in names[:6]]

    def from_link(self, url: str) -> dict:
        """Analyse un lien et propose ce qu'on peut installer : skills (SKILL.md), serveur MCP (Node ou Python), plugin
        (manifest.json). Rien n'est exécuté ici : chaque proposition s'installe ensuite avec install(id)."""
        L = self.parse_link(url)
        if not L:
            return {"error": "Lien non reconnu. Colle un lien GitHub (dépôt, dossier ou fichier), npm (npmjs.com/package/…) ou PyPI (pypi.org/project/…)."}
        out = []
        if L["kind"] == "npm":
            try:
                meta = self._json(f"https://registry.npmjs.org/{urllib.parse.quote(L['name'], safe='@')}")
            except Exception:
                return {"error": f"Paquet npm « {L['name']} » introuvable."}
            latest = (meta.get("dist-tags") or {}).get("latest", "")
            out.append({"id": f"link:npm:{L['name']}", "kind": "mcp", "source": "npm", "name": L["name"], "title": L["name"].split("/")[-1],
                        "description": meta.get("description", ""), "launch": {"kind": "npm", "id": L["name"], "version": "", "args": []},
                        "env": self._env_from_readme(meta.get("readme", "")), "install_name": _safe(L["name"].split("/")[-1]), "category": "MCP",
                        "url": f"https://www.npmjs.com/package/{L['name']}", "logo": "", "version": latest,
                        "why": "Paquet npm : lancé avec npx (Node.js)."})
            return {"source": {"title": L["name"], "url": out[0]["url"], "description": out[0]["description"]}, "items": self._mark(out)}
        if L["kind"] == "pypi":
            try:
                meta = self._json(f"https://pypi.org/pypi/{L['name']}/json").get("info", {})
            except Exception:
                return {"error": f"Paquet PyPI « {L['name']} » introuvable."}
            out.append({"id": f"link:pypi:{L['name']}", "kind": "mcp", "source": "PyPI", "name": L["name"], "title": L["name"],
                        "description": meta.get("summary", ""), "launch": {"kind": "pypi", "id": L["name"], "version": "", "args": []},
                        "env": self._env_from_readme(meta.get("description", "")), "install_name": _safe(L["name"]), "category": "MCP",
                        "url": f"https://pypi.org/project/{L['name']}", "logo": "", "why": "Paquet Python : lancé avec uvx."})
            return {"source": {"title": L["name"], "url": out[0]["url"], "description": out[0]["description"]}, "items": self._mark(out)}
        repo = L["repo"]
        try:
            meta = self._json(f"{GITHUB}/repos/{repo}")
        except urllib.error.HTTPError as e:
            return {"error": "Dépôt introuvable (ou privé)." if e.code == 404 else f"GitHub refuse pour l'instant (code {e.code}, souvent la limite d'appels : réessaie dans une heure)."}
        except Exception as e:
            return {"error": f"GitHub ne répond pas ({str(e)[:80]})."}
        branch = L["ref"] or meta.get("default_branch") or "main"
        files = self._tree(repo, branch)
        sub = L["path"]
        if L["blob"] and sub:
            sub = sub.rsplit("/", 1)[0] if "/" in sub else ""
        scoped = [f for f in files if not sub or f == sub or f.startswith(sub + "/")]
        owner = repo.split("/")[0].lower()
        info = {"title": meta.get("full_name", repo), "url": meta.get("html_url", f"https://github.com/{repo}"), "description": meta.get("description") or "",
                "stars": meta.get("stargazers_count", 0), "license": (meta.get("license") or {}).get("spdx_id") or "", "updated": (meta.get("pushed_at") or "")[:10],
                "logo": f"gh:{owner}"}
        raw = lambda path: self._get(f"{RAW}/{repo}/{branch}/{path}", accept="text/plain")  # noqa: E731
        readme = ""
        rp = next((f for f in scoped if re.fullmatch((re.escape(sub) + "/" if sub else "") + r"readme(\.\w+)?", f, re.I)), None) or \
            next((f for f in files if re.fullmatch(r"readme(\.\w+)?", f, re.I)), None)
        if rp:
            try:
                readme = raw(rp)[:20000]
            except Exception:
                pass
        base = (sub + "/") if sub else ""
        # 1. skills
        skills = [f for f in scoped if f.endswith("SKILL.md")][:40]
        if L["blob"] and L["path"].endswith("SKILL.md"):
            skills = [L["path"]]
        for p in skills:
            try:
                sm = self._skill_meta(repo, branch, p)
            except Exception:
                sm = {}
            name = sm.get("name") or (p.rsplit("/", 2)[-2] if "/" in p else repo.split("/")[1])
            out.append({"id": f"link:skill:{repo}@{branch}:{p}", "kind": "skill", "source": "GitHub", "name": name, "title": name,
                        "description": sm.get("description", ""), "repo": repo, "branch": branch, "path": p, "install_name": _safe(name),
                        "category": "Skill", "url": f"https://github.com/{repo}/blob/{branch}/{p}", "logo": f"gh:{owner}",
                        "why": "Fichier SKILL.md : des instructions que l'IA suit pour ce genre de tâche."})
        # 2. serveur MCP Node
        if base + "package.json" in files:
            try:
                pkg = json.loads(raw(base + "package.json"))
            except Exception:
                pkg = {}
            deps = {**(pkg.get("dependencies") or {}), **(pkg.get("devDependencies") or {})}
            is_mcp = any("modelcontextprotocol" in d or d in ("fastmcp", "mcp-framework") for d in deps) or "mcp" in (pkg.get("name") or "").lower()
            if is_mcp and pkg.get("name"):
                published = False
                if not pkg.get("private"):
                    try:
                        self._json(f"https://registry.npmjs.org/{urllib.parse.quote(pkg['name'], safe='@')}")
                        published = True
                    except Exception:
                        published = False
                spec = pkg["name"] if published else f"github:{repo}"
                out.append({"id": f"link:mcp-npm:{repo}:{sub}", "kind": "mcp", "source": "GitHub", "name": pkg["name"], "title": pkg["name"].split("/")[-1],
                            "description": pkg.get("description") or info["description"], "launch": {"kind": "npm", "id": spec, "version": "", "args": []},
                            "env": self._env_from_readme(readme), "install_name": _safe(pkg["name"].split("/")[-1]), "category": "MCP",
                            "url": info["url"], "logo": f"gh:{owner}",
                            "why": "Serveur MCP Node.js" + (" publié sur npm (npx)." if published else " lancé directement depuis GitHub (npx github:…).")})
        # 3. serveur MCP Python
        if base + "pyproject.toml" in files:
            try:
                txt = raw(base + "pyproject.toml")
            except Exception:
                txt = ""
            if re.search(r"""["'](?:mcp|fastmcp)(?:\[[^\]]*\])?\s*(?:[<>=~!]|["'])""", txt) or re.search(r"""^name\s*=\s*["'][^"']*mcp""", txt, re.M):
                nm = re.search(r"""^name\s*=\s*["']([^"']+)""", txt, re.M)
                scripts = re.search(r"\[project\.scripts\]\s*\n\s*([\w.-]+)\s*=", txt)
                name = nm.group(1) if nm else repo.split("/")[1]
                published = False
                try:
                    self._json(f"https://pypi.org/pypi/{name}/json"); published = True
                except Exception:
                    pass
                launch = {"kind": "pypi", "id": name, "version": "", "args": []} if published else \
                    {"kind": "pypi", "id": scripts.group(1) if scripts else name, "version": "", "args": [],
                     "pre": ["--from", f"git+https://github.com/{repo}" + (f"#subdirectory={sub}" if sub else "")]}
                out.append({"id": f"link:mcp-py:{repo}:{sub}", "kind": "mcp", "source": "GitHub", "name": name, "title": name,
                            "description": info["description"], "launch": launch, "env": self._env_from_readme(readme), "install_name": _safe(name),
                            "category": "MCP", "url": info["url"], "logo": f"gh:{owner}",
                            "why": "Serveur MCP Python" + (" publié sur PyPI (uvx)." if published else " lancé directement depuis GitHub (uvx --from git+…).")})
        # 4. plugin NoctysAI
        if base + "manifest.json" in files:
            out.append({"id": f"link:plugin:{repo}", "kind": "plugin", "source": "GitHub", "name": repo.split("/")[1], "title": repo.split("/")[1],
                        "description": info["description"], "repo": repo, "install_name": _safe(repo.split("/")[1]), "category": "Plugin",
                        "url": info["url"], "logo": f"gh:{owner}", "why": "Plugin avec manifest.json : un nouvel outil pour l'IA."})
        return {"source": info, "items": self._mark(out), "branch": branch,
                "hint": "" if out else "Rien d'installable tel quel (ni SKILL.md, ni serveur MCP, ni manifest.json). "
                                       "« Créer un outil avec l'IA » peut écrire un outil qui utilise ce projet."}

    def get(self, item_id: str) -> dict | None:
        it = self.items.get(item_id)
        if it:
            return it
        prefix = item_id.split(":", 1)[0]
        if prefix == "int":
            self._mark(self.search_integrations(""))
        elif item_id.startswith("plugin:builtin/"):
            self._mark(self.search_plugins(""))
        elif item_id.startswith("skill:builtin/"):
            self._mark(self.search_skills(""))
        elif prefix == "api":
            self._mark(self.search_apis(item_id[4:].split("|")[0]))
        elif prefix == "mcp":
            self._mark(self.search_mcp(item_id[4:].split("/")[-1]))
        return self.items.get(item_id)

    def details(self, item_id: str) -> dict:
        it = self.get(item_id)
        if not it:
            return {"error": "Fiche introuvable : relance la recherche."}
        out = dict(it)
        if it["kind"] == "plugin" and it["id"].startswith("plugin:builtin/"):
            out["code"] = self.catalog[it["name"]]["code"]
        elif it["kind"] in ("mcp", "integration") and not it.get("builtin"):
            try:
                cfg = self._mcp_config(it, {e["name"]: "•••" for e in it.get("env", [])})
                out["command_preview"] = " ".join([Path(cfg["command"]).name] + cfg["args"])
            except Exception as e:
                out["command_preview"] = str(e)
        elif it["kind"] == "skill" and it["id"].startswith("skill:builtin/"):
            out["preview"] = self.builtin_skills[it["name"]]["body"]
        elif it["kind"] == "skill" and not it.get("collection"):
            try:
                out["preview"] = self._get(f"{RAW}/{it['repo']}/{it['branch']}/{it['path']}", accept="text/plain")[:6000]
            except Exception:
                out["preview"] = ""
        elif it["kind"] == "api":
            out["prefill"] = self.api_prefill(it)
        return out

    def install(self, item_id: str, env: dict | None = None) -> dict:
        it = self.get(item_id)
        if not it:
            return {"ok": False, "result": "Fiche introuvable : relance la recherche puis réessaie."}
        try:
            if it.get("builtin"):
                return {"ok": True, "open": it["launch"]["open"], "result": it.get("note") or "Déjà intégré."}
            if it["kind"] == "api":
                return {"ok": False, "prefill": self.api_prefill(it),
                        "result": "Vérifie l'adresse et colle ta clé si besoin : le connecteur s'ouvre pré-rempli."}
            if it["kind"] in ("mcp", "integration"):
                cfg = self._mcp_config(it, env or {})
                msg = self.mcp.upsert(cfg)
                ok = "enregistré" in msg
                if ok and it.get("oauth"):
                    msg = (f"« {it['title']} » est ajouté. Clique sur « Se connecter » : ton navigateur s'ouvre sur la page de "
                           f"connexion du service.")
                elif ok:
                    msg = f"« {it['title']} » est ajouté. Il démarre à la première utilisation (le premier lancement télécharge le paquet)."
            elif it["kind"] == "skill" and it["id"].startswith("skill:builtin/"):
                k = self.builtin_skills[it["name"]]
                msg = self.skills.save(k["name"], k["description"], k["body"], True)
                ok = "enregistré" in msg
            elif it["kind"] == "skill":
                if it.get("collection"):
                    paths = [p for p in self._tree(it["repo"], it["branch"]) if p.endswith("SKILL.md")][:40]
                    if not paths:
                        return {"ok": False, "result": "Ce dépôt ne contient aucun SKILL.md."}
                    done = [self._install_skill_path(it["repo"], it["branch"], p) for p in paths]
                    msg, ok = f"{len(done)} skills installés depuis {it['repo']}.", True
                else:
                    msg = self._install_skill_path(it["repo"], it["branch"], it["path"])
                    ok = "enregistré" in msg
            elif it["id"].startswith("plugin:builtin/"):
                p = self.catalog[it["name"]]
                if it["name"] in self._installed()["plugin"]:
                    return {"ok": True, "result": f"Le plugin « {it['name']} » est déjà installé."}
                msg = self.tool_creator.create_tool(p["name"], p["description"], p["code"], "run", p["parameters"])
                ok = "créé" in msg and "non créé" not in msg
                msg = msg.split(" Teste-le")[0]
            else:
                msg = self.plugins.install_from_github(f"https://github.com/{it['repo']}")
                ok = "installé" in msg
        except ValueError as e:
            return {"ok": False, "result": str(e), "needs_env": True}
        except Exception as e:
            return {"ok": False, "result": f"Échec de l'installation : {str(e)[:300]}"}
        it["installed"] = ok or it.get("installed", False)
        return {"ok": ok, "result": msg, "oauth": bool(it.get("oauth")) and ok, "name": it.get("install_name")}

    def uninstall(self, item_id: str) -> dict:
        it = self.get(item_id)
        if not it:
            return {"ok": False, "result": "Fiche introuvable."}
        if it["kind"] in ("mcp", "integration"):
            self.mcp.stop_server(it["install_name"])
            self.mcp.save([c for c in self.mcp.load() if c.get("name") != it["install_name"]])
            msg = f"« {it['title']} » retiré."
        elif it["kind"] == "skill":
            msg = self.skills.remove(it["install_name"])
        elif it["kind"] == "api" and getattr(self, "connectors", None):
            msg = self.connectors.remove(it["install_name"])
        else:
            msg = self.plugins.remove(it["install_name"])
        it["installed"] = False
        return {"ok": True, "result": msg}
