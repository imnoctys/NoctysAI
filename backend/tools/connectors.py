"""
Connecteurs API : n'importe quel service web joignable en HTTP (GitHub, Notion, Telegram,
Home Assistant, une API d'IA compatible OpenAI, ton propre serveur...).

Chaque connecteur = une adresse de base + une façon de s'authentifier + une clé. La clé est gardée sur
ta machine (memory/connectors.json), scellée par Windows, ajoutée automatiquement à chaque appel, jamais renvoyée à
l'interface ni montrée à l'IA : l'IA appelle simplement call_api("github", "GET", "/user/repos").
"""
import json
import threading
from pathlib import Path

import httpx

from .accounts import SEALED, reveal, seal

MASK = "••••••••"
MAX_RESPONSE_CHARS = 12000

TEMPLATES = [
    {"id": "github", "name": "github", "title": "GitHub", "base_url": "https://api.github.com",
     "auth": "bearer", "headers": {"Accept": "application/vnd.github+json"},
     "description": "Tes dépôts, issues, pull requests. Jeton : GitHub → Settings → Developer settings → Tokens."},
    {"id": "openai_compat", "name": "ia-externe", "title": "API d'IA compatible OpenAI",
     "base_url": "https://api.openai.com/v1", "auth": "bearer", "headers": {},
     "description": "OpenAI, OpenRouter, Groq, Mistral, LM Studio... (POST /chat/completions). Change l'adresse selon le fournisseur."},
    {"id": "notion", "name": "notion", "title": "Notion", "base_url": "https://api.notion.com/v1",
     "auth": "bearer", "headers": {"Notion-Version": "2022-06-28"},
     "description": "Pages et bases Notion. Crée une intégration interne et partage-lui les pages voulues."},
    {"id": "telegram", "name": "telegram", "title": "Bot Telegram", "base_url": "https://api.telegram.org/bot{secret}",
     "auth": "url", "headers": {},
     "description": "Clé = le jeton donné par @BotFather. Ex : POST /sendMessage {chat_id, text}."},
    {"id": "home_assistant", "name": "maison", "title": "Home Assistant", "base_url": "http://homeassistant.local:8123/api",
     "auth": "bearer", "headers": {},
     "description": "Piloter ta maison connectée. Jeton : ton profil Home Assistant → Jetons d'accès longue durée."},
    {"id": "custom", "name": "mon-api", "title": "Autre API", "base_url": "https://",
     "auth": "bearer", "headers": {}, "description": "N'importe quelle API HTTP."},
]

AUTH_TYPES = {
    "none": "Aucune",
    "bearer": "Jeton (Authorization: Bearer …)",
    "header": "En-tête personnalisé",
    "query": "Paramètre dans l'adresse",
    "url": "Dans l'adresse, à la place de {secret}",
}


class ConnectorStore:
    def __init__(self, path: str):
        self.path = Path(path)
        self._lock = threading.Lock()
        if any(c.get("secret") and not SEALED.match(c["secret"]) for c in self._raw()):      # enregistré en clair avant la 2.0
            self._save(self.load())

    def _raw(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def load(self) -> list[dict]:
        return [{**c, "secret": reveal(c.get("secret"))} for c in self._raw()]

    def _save(self, items: list[dict]):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps([{**c, "secret": seal(c.get("secret") or "")} for c in items], ensure_ascii=False, indent=2), encoding="utf-8")

    def public_list(self) -> list[dict]:
        """Pour l'interface : tout sauf la clé (remplacée par un masque si elle existe)."""
        return [{**c, "secret": MASK if c.get("secret") else ""} for c in self.load()]

    def upsert(self, data: dict) -> str:
        name = "".join(ch if ch.isalnum() or ch in "-_" else "-" for ch in str(data.get("name", "")).strip().lower()).strip("-")
        if not name:
            return "Nom manquant."
        base_url = str(data.get("base_url", "")).strip().rstrip("/")
        if not base_url.startswith(("http://", "https://")):
            return "L'adresse doit commencer par http:// ou https://"
        auth = data.get("auth", "none")
        if auth not in AUTH_TYPES:
            return "Type d'authentification inconnu."
        if auth == "url" and "{secret}" not in base_url:
            return "Avec ce type d'authentification, l'adresse doit contenir {secret} à l'endroit de la clé."
        with self._lock:
            items = self.load()
            old = next((c for c in items if c["name"] == name), {})
            secret = str(data.get("secret", ""))
            if secret == MASK:
                secret = old.get("secret", "")  # champ laissé masqué = on garde la clé existante
            headers = data.get("headers") or {}
            if isinstance(headers, str):
                try:
                    headers = json.loads(headers) if headers.strip() else {}
                except json.JSONDecodeError:
                    return "En-têtes : JSON invalide (ex : {\"Accept\": \"application/json\"})."
            item = {
                "name": name, "base_url": base_url, "auth": auth, "secret": secret,
                "auth_name": str(data.get("auth_name", "")).strip(),
                "headers": {str(k): str(v) for k, v in headers.items()},
                "description": str(data.get("description", "")),
                "enabled": bool(data.get("enabled", True)),
            }
            self._save([c for c in items if c["name"] != name] + [item])
        return f"Connecteur « {name} » enregistré."

    def remove(self, name: str) -> str:
        with self._lock:
            self._save([c for c in self.load() if c["name"] != name])
        return f"Connecteur « {name} » supprimé."

    def set_enabled(self, name: str, enabled: bool) -> str:
        with self._lock:
            items = self.load()
            for c in items:
                if c["name"] == name:
                    c["enabled"] = bool(enabled)
            self._save(items)
        return f"« {name} » {'activé' if enabled else 'désactivé'}."

    def describe(self) -> str:
        items = [c for c in self.load() if c.get("enabled", True)]
        if not items:
            return "Aucun connecteur API configuré (onglet Extensions → Connecteurs API)."
        return "\n".join(f"- {c['name']} : {c['base_url']} — {c.get('description', '')}" for c in items)

    def call(self, connector: str, method: str = "GET", path: str = "", params: dict | None = None,
             body=None, headers: dict | None = None) -> str:
        c = next((x for x in self.load() if x["name"] == connector), None)
        if not c:
            return f"Connecteur inconnu : {connector}.\n{self.describe()}"
        if not c.get("enabled", True):
            return f"Le connecteur « {connector} » est désactivé (onglet Extensions)."
        method = method.upper()
        if method not in ("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"):
            return f"Méthode HTTP invalide : {method}"
        if path.startswith(("http://", "https://")):
            return "Donne un chemin relatif à l'adresse du connecteur (ex : /user/repos), pas une adresse complète."
        secret = c.get("secret", "")
        base = c["base_url"]
        if c["auth"] == "url":
            if not secret:
                return f"Le connecteur « {connector} » n'a pas de clé (onglet Extensions)."
            base = base.replace("{secret}", secret)
        url = base + ("/" + path.lstrip("/") if path else "")
        all_headers = {**c.get("headers", {}), **{str(k): str(v) for k, v in (headers or {}).items()}}
        query = dict(params or {})
        if secret:
            if c["auth"] == "bearer":
                all_headers["Authorization"] = f"Bearer {secret}"
            elif c["auth"] == "header":
                all_headers[c.get("auth_name") or "X-API-Key"] = secret
            elif c["auth"] == "query":
                query[c.get("auth_name") or "api_key"] = secret
        try:
            kwargs = {"params": query, "headers": all_headers, "timeout": 60, "follow_redirects": True}
            if body is not None:
                if isinstance(body, (dict, list)):
                    kwargs["json"] = body
                else:
                    kwargs["content"] = str(body)
            resp = httpx.request(method, url, **kwargs)
        except Exception as e:
            return f"Erreur réseau vers {connector} : {str(e).replace(secret, MASK) if secret else e}"
        text = resp.text
        try:
            text = json.dumps(resp.json(), ensure_ascii=False, indent=2)
        except Exception:
            pass
        if secret:
            text = text.replace(secret, MASK)  # au cas où le service renverrait la clé
        if len(text) > MAX_RESPONSE_CHARS:
            text = text[:MAX_RESPONSE_CHARS] + f"\n[... {len(text) - MAX_RESPONSE_CHARS} caractères tronqués]"
        return f"HTTP {resp.status_code} {resp.reason_phrase}\n{text}"
