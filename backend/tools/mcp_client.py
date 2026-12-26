"""
Client MCP (Model Context Protocol) — le standard de connecteurs utilisé par Claude et d'autres :
des centaines de serveurs existent (fichiers, GitHub, navigateur, bases de données, Slack...).

Implémenté sans dépendance : MCP sur « stdio » = des messages JSON-RPC 2.0, un par ligne, échangés avec
un programme lancé en sous-processus. Un fil de lecture par serveur reçoit les réponses ; les appels
sont bloquants (avec délai max) et l'agent les fait tourner hors de la boucle principale.

Configuration (memory/mcp_servers.json, modifiable dans l'onglet Extensions) :
    {"name": "fichiers", "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:/Users/moi/Documents"],
     "env": {"CLE": "valeur"}, "enabled": true, "description": "..."}
"""
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from concurrent.futures import Future
from concurrent.futures import TimeoutError as FutureTimeout
from pathlib import Path

from .accounts import SEALED, reveal, seal

PROTOCOL_VERSION = "2025-03-26"
CALL_TIMEOUT = 120
START_TIMEOUT = 90  # un « npx -y ... » peut télécharger le serveur au premier lancement

# Modèles prêts à l'emploi pour l'interface (l'utilisateur complète chemins et clés)
TEMPLATES = [
    {"id": "filesystem", "name": "fichiers", "title": "Fichiers de ton PC",
     "description": "Lire, chercher et modifier des fichiers dans les dossiers que tu choisis (hors sandbox).",
     "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:/Users/TOI/Documents"],
     "env": {}, "needs": "Node.js", "fields": [{"arg_index": 2, "label": "Dossier autorisé"}]},
    {"id": "github", "name": "github", "title": "GitHub (serveur officiel)",
     "description": "Dépôts, issues, pull requests, code : le serveur MCP officiel de GitHub, via Docker.",
     "command": "docker", "args": ["run", "-i", "--rm", "-e", "GITHUB_PERSONAL_ACCESS_TOKEN", "ghcr.io/github/github-mcp-server"],
     "env": {"GITHUB_PERSONAL_ACCESS_TOKEN": ""}, "needs": "Docker",
     "fields": [{"env": "GITHUB_PERSONAL_ACCESS_TOKEN", "label": "Jeton GitHub (Settings → Developer settings)", "secret": True}]},
    {"id": "fetch", "name": "fetch", "title": "Lecture de pages web",
     "description": "Récupère une page web et la convertit en texte lisible pour l'IA.",
     "command": "uvx", "args": ["mcp-server-fetch"], "env": {}, "needs": "uv"},
    {"id": "memory", "name": "graphe-memoire", "title": "Mémoire en graphe",
     "description": "Une mémoire structurée (entités, relations) que l'IA enrichit au fil du temps.",
     "command": "npx", "args": ["-y", "@modelcontextprotocol/server-memory"], "env": {}, "needs": "Node.js"},
    {"id": "thinking", "name": "reflexion", "title": "Réflexion étape par étape",
     "description": "Un outil pour découper un problème complexe en étapes de raisonnement révisables.",
     "command": "npx", "args": ["-y", "@modelcontextprotocol/server-sequential-thinking"], "env": {}, "needs": "Node.js"},
    {"id": "custom", "name": "mon-serveur", "title": "Autre serveur MCP",
     "description": "N'importe quel serveur MCP « stdio » : renseigne sa commande et ses arguments.",
     "command": "", "args": [], "env": {}, "needs": ""},
]


class MCPError(Exception):
    pass


class MCPServer:
    """Une connexion vivante à un serveur MCP."""

    def __init__(self, config: dict, log_dir: Path):
        self.config = config
        self.name = config["name"]
        self.proc = None
        self.tools: list[dict] = []
        self.server_info: dict = {}
        self._pending: dict[int, Future] = {}
        self._next_id = 1
        self._lock = threading.Lock()
        self._log_path = log_dir / f"mcp_{self.name}.log"
        self.last_error = ""

    # ---------- cycle de vie ----------

    def start(self):
        command = self.config.get("command", "").strip()
        if not command:
            raise MCPError("Aucune commande configurée.")
        resolved = shutil.which(command) or command  # sous Windows : npx -> npx.cmd
        env = os.environ.copy()
        env.update({k: str(v) for k, v in (self.config.get("env") or {}).items()})
        self._log_path.parent.mkdir(parents=True, exist_ok=True)
        log = open(self._log_path, "a", encoding="utf-8", errors="replace")
        log.write(f"\n=== {time.strftime('%Y-%m-%d %H:%M:%S')} démarrage : {command} {self.config.get('args')}\n")
        log.flush()
        kwargs = {}
        if sys.platform == "win32":
            kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
        try:
            self.proc = subprocess.Popen(
                [resolved, *[str(a) for a in self.config.get("args", [])]],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, env=env,
                cwd=self.config.get("cwd") or None, **kwargs,
            )
        except FileNotFoundError:
            raise MCPError(f"Commande introuvable : « {command} ». "
                           + {"npx": "Installe Node.js (relance Setup-NoctysAI).",
                              "uvx": "Installe uv (relance Setup-NoctysAI).",
                              "docker": "Installe et lance Docker Desktop."}.get(command, "Vérifie qu'elle est installée."))
        threading.Thread(target=self._reader, daemon=True).start()
        result = self._request("initialize", {
            "protocolVersion": PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": {"name": "agent-ia-local", "version": "1.0"},
        }, timeout=float(self.config.get("start_timeout") or START_TIMEOUT))
        self.server_info = result.get("serverInfo", {})
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        self.refresh_tools()

    def stop(self):
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.stdin.close()
                self.proc.wait(timeout=3)
            except Exception:
                if sys.platform == "win32":      # npx lance node dans un sous-processus : tout l'arbre, sinon il reste
                    subprocess.run(["taskkill", "/F", "/T", "/PID", str(self.proc.pid)], capture_output=True, timeout=15, creationflags=subprocess.CREATE_NO_WINDOW)
                self.proc.kill()
        for fut in list(self._pending.values()):
            if not fut.done():
                fut.set_exception(MCPError("Serveur arrêté."))
        self._pending.clear()

    @property
    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    # ---------- protocole ----------

    def _send(self, message: dict):
        if not self.alive:
            raise MCPError("Le serveur MCP n'est pas démarré.")
        data = (json.dumps(message, ensure_ascii=False) + "\n").encode("utf-8")
        with self._lock:
            self.proc.stdin.write(data)
            self.proc.stdin.flush()

    def _request(self, method: str, params: dict | None = None, timeout: float = CALL_TIMEOUT):
        with self._lock:
            req_id = self._next_id
            self._next_id += 1
            fut = Future()
            self._pending[req_id] = fut
        message = {"jsonrpc": "2.0", "id": req_id, "method": method}
        if params is not None:
            message["params"] = params
        self._send(message)
        try:
            return fut.result(timeout=timeout)
        except (TimeoutError, FutureTimeout):
            raise MCPError(f"Pas de réponse de « {self.name} » après {timeout:.0f} s ({method}).")
        finally:
            self._pending.pop(req_id, None)

    def _reader(self):
        for raw in self.proc.stdout:
            line = raw.decode("utf-8", errors="replace").strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except json.JSONDecodeError:
                continue  # un serveur qui écrit autre chose sur stdout : on ignore la ligne
            if "id" in msg and ("result" in msg or "error" in msg):
                fut = self._pending.get(msg["id"])
                if fut and not fut.done():
                    if "error" in msg:
                        err = msg["error"]
                        fut.set_exception(MCPError(f"{err.get('message', err)} (code {err.get('code')})"))
                    else:
                        fut.set_result(msg.get("result") or {})
            elif "id" in msg and "method" in msg:
                # Requête du serveur vers nous (ping, roots...) : on répond pour ne pas le bloquer
                if msg["method"] == "ping":
                    reply = {"jsonrpc": "2.0", "id": msg["id"], "result": {}}
                elif msg["method"] == "roots/list":
                    reply = {"jsonrpc": "2.0", "id": msg["id"], "result": {"roots": []}}
                else:
                    reply = {"jsonrpc": "2.0", "id": msg["id"],
                             "error": {"code": -32601, "message": f"Non pris en charge : {msg['method']}"}}
                try:
                    self._send(reply)
                except Exception:
                    pass
        for fut in list(self._pending.values()):  # le serveur s'est arrêté
            if not fut.done():
                fut.set_exception(MCPError(f"Le serveur « {self.name} » s'est arrêté (voir logs/mcp_{self.name}.log)."))

    def refresh_tools(self):
        tools, cursor = [], None
        while True:
            result = self._request("tools/list", {"cursor": cursor} if cursor else {})
            tools.extend(result.get("tools", []))
            cursor = result.get("nextCursor")
            if not cursor:
                break
        self.tools = tools

    def call_tool(self, tool: str, arguments: dict) -> str:
        result = self._request("tools/call", {"name": tool, "arguments": arguments or {}})
        parts = []
        for item in result.get("content", []):
            kind = item.get("type")
            if kind == "text":
                parts.append(item.get("text", ""))
            elif kind == "resource":
                res = item.get("resource", {})
                parts.append(res.get("text") or f"[ressource {res.get('uri')}]")
            else:
                parts.append(f"[contenu {kind} non affiché]")
        if "structuredContent" in result and not parts:
            parts.append(json.dumps(result["structuredContent"], ensure_ascii=False, indent=2))
        text = "\n".join(parts) or "(réponse vide)"
        return ("Erreur de l'outil : " + text) if result.get("isError") else text


class MCPManager:
    def __init__(self, config_path: str, log_dir: str):
        self.path = Path(config_path)
        self.log_dir = Path(log_dir)
        self.servers: dict[str, MCPServer] = {}
        self._lock = threading.Lock()
        if any(v and not SEALED.match(str(v)) for c in self._raw() for v in (c.get("env") or {}).values()):      # jetons en clair avant la 2.0
            self.save(self.load())

    # ---------- configuration ----------

    def _raw(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def load(self) -> list[dict]:
        return [{**c, "env": {k: reveal(v) for k, v in (c.get("env") or {}).items()}} for c in self._raw()]

    def save(self, configs: list[dict]):
        """Les variables d'environnement portent souvent un jeton : elles sont scellées par Windows."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps([{**c, "env": {k: seal(str(v)) for k, v in (c.get("env") or {}).items()}} for c in configs], ensure_ascii=False, indent=2), encoding="utf-8")

    def upsert(self, config: dict) -> str:
        name = "".join(c if c.isalnum() or c in "-_" else "-" for c in config.get("name", "").strip().lower()).strip("-")
        if not name:
            return "Nom manquant."
        clean = {
            "name": name,
            "command": str(config.get("command", "")).strip(),
            "args": [str(a) for a in config.get("args", []) if str(a) != ""],
            "env": {str(k): str(v) for k, v in (config.get("env") or {}).items() if str(k).strip()},
            "enabled": bool(config.get("enabled", True)),
            "description": str(config.get("description", "")),
        }
        for extra in ("start_timeout", "logo", "source"):
            if config.get(extra):
                clean[extra] = config[extra]
        configs = [c for c in self.load() if c["name"] != name]
        # Une clé laissée masquée dans le formulaire = on garde l'ancienne valeur
        old = next((c for c in self.load() if c["name"] == name), None)
        if old:
            for k, v in clean["env"].items():
                if v == MASK:
                    clean["env"][k] = old.get("env", {}).get(k, "")
        configs.append(clean)
        self.save(configs)
        self.stop_server(name)
        return f"Serveur MCP « {name} » enregistré."

    def import_config(self, data: dict) -> str:
        """Importe la configuration au format de Claude Desktop / Cursor / VS Code :
        {"mcpServers": {"nom": {"command": "...", "args": [...], "env": {...}}}} (ou directement le dictionnaire)."""
        servers = data.get("mcpServers") or data.get("servers") or data
        if not isinstance(servers, dict) or not servers:
            return "Rien à importer : colle un JSON du type {\"mcpServers\": {\"nom\": {\"command\": ..., \"args\": [...]}}}."
        done, skipped = [], []
        for name, cfg in servers.items():
            if not isinstance(cfg, dict):
                skipped.append(f"{name} (format inconnu)")
                continue
            if not cfg.get("command"):
                kind = "serveur distant (url)" if cfg.get("url") else "pas de commande"
                skipped.append(f"{name} ({kind} — seuls les serveurs locaux « stdio » sont gérés)")
                continue
            args = cfg.get("args") or []
            if isinstance(args, str):
                args = args.split()
            self.upsert({"name": name, "command": cfg["command"], "args": args, "env": cfg.get("env") or {},
                         "description": cfg.get("description", ""), "enabled": not cfg.get("disabled", False)})
            done.append(name)
        msg = f"{len(done)} serveur(s) importé(s)" + (f" : {', '.join(done)}." if done else ".")
        if skipped:
            msg += " Ignoré(s) : " + " ; ".join(skipped)
        return msg

    def remove(self, name: str) -> str:
        self.stop_server(name)
        self.save([c for c in self.load() if c["name"] != name])
        return f"Serveur MCP « {name} » supprimé."

    def set_enabled(self, name: str, enabled: bool) -> str:
        configs = self.load()
        for c in configs:
            if c["name"] == name:
                c["enabled"] = bool(enabled)
        self.save(configs)
        if not enabled:
            self.stop_server(name)
        return f"« {name} » {'activé' if enabled else 'désactivé'}."

    # ---------- connexions ----------

    def get(self, name: str) -> MCPServer:
        with self._lock:
            server = self.servers.get(name)
            if server and server.alive:
                return server
            config = next((c for c in self.load() if c["name"] == name), None)
            if not config:
                raise MCPError(f"Serveur MCP inconnu : {name}. Disponibles : {', '.join(self.enabled_names()) or '(aucun)'}")
            if not config.get("enabled", True):
                raise MCPError(f"Le serveur « {name} » est désactivé (onglet Extensions).")
            server = MCPServer(config, self.log_dir)
            try:
                server.start()
            except Exception as e:
                server.stop()
                raise MCPError(f"Impossible de démarrer « {name} » : {e}")
            self.servers[name] = server
            return server

    def stop_server(self, name: str):
        with self._lock:
            server = self.servers.pop(name, None)
        if server:
            server.stop()

    def stop_all(self):
        for name in list(self.servers):
            self.stop_server(name)

    def enabled_names(self) -> list[str]:
        return [c["name"] for c in self.load() if c.get("enabled", True)]

    # ---------- pour l'agent ----------

    def list_tools(self, server: str | None = None) -> str:
        names = [server] if server else self.enabled_names()
        if not names:
            return "Aucun serveur MCP configuré (onglet Extensions → Serveurs MCP)."
        out = []
        for name in names:
            try:
                srv = self.get(name)
            except MCPError as e:
                out.append(f"## {name}\n(indisponible : {e})")
                continue
            lines = [f"## {name}"]
            for t in srv.tools:
                props = (t.get("inputSchema") or {}).get("properties", {})
                required = set((t.get("inputSchema") or {}).get("required", []))
                params = ", ".join(f"{p}{'' if p in required else '?'}: {v.get('type', 'any')}" for p, v in props.items())
                desc = (t.get("description") or "").strip().splitlines()[0:1]
                lines.append(f"- {t['name']}({params}) — {desc[0] if desc else ''}")
            out.append("\n".join(lines))
        return "\n\n".join(out)

    def hints(self, server: str, tool: str) -> dict:
        """Ce que le serveur dit de cet outil : readOnlyHint, destructiveHint…"""
        return next((t.get("annotations") or {} for t in self.get(server).tools if t.get("name") == tool), {})

    def call(self, server: str, tool: str, arguments: dict | None = None) -> str:
        srv = self.get(server)
        try:
            return srv.call_tool(tool, arguments or {})
        except MCPError as e:
            if not srv.alive:  # le serveur est tombé : une seule nouvelle tentative
                self.stop_server(server)
                return self.get(server).call_tool(tool, arguments or {})
            raise e

    def status(self) -> list[dict]:
        out = []
        for c in self.load():
            srv = self.servers.get(c["name"])
            out.append({
                **c,
                "env": {k: (MASK if v else "") for k, v in c.get("env", {}).items()},
                "running": bool(srv and srv.alive),
                "tools": [t["name"] for t in srv.tools] if srv and srv.alive else [],
            })
        return out

    def test(self, name: str) -> dict:
        self.stop_server(name)
        try:
            srv = self.get(name)
            return {"ok": True, "result": f"Connecté à « {name} » : {len(srv.tools)} outil(s).",
                    "tools": [{"name": t["name"], "description": (t.get("description") or "")[:200]} for t in srv.tools]}
        except Exception as e:
            return {"ok": False, "result": str(e), "tools": []}


MASK = "••••••••"
