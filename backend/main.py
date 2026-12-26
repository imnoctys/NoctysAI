import asyncio
from contextlib import asynccontextmanager
import warnings as _warnings
_warnings.filterwarnings("ignore", message=r"(?s)\s*on_event is deprecated")   # bruit dans serveur-erreurs.log
import base64
import json
import urllib.parse
import os
import re
import shutil
import subprocess
import threading
import sys
import time
import uuid
from pathlib import Path

import httpx
import yaml
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
import mimetypes
mimetypes.add_type("application/manifest+json", ".webmanifest")
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse

sys.path.append(str(Path(__file__).parent))

from llm_client import LLMClient
from agent import REMOTE, Agent
from autonomous import AutonomousRunner, keep_awake
from tools.file_tools import FileTools
from tools.web_tools import WebTools
from tools.shell_tools import ShellTools
from tools.plugin_loader import PluginLoader
from tools.marketplace import Marketplace
from tools.logos import LogoCache
from plugin_catalog import PLUGINS as PLUGIN_CATALOG
from integrations_catalog import INTEGRATIONS
from skills_catalog import SKILLS as BUILTIN_SKILLS
from tools.self_edit import SelfEditTools
from tools.tool_creator import ToolCreator
from tools.vision import VisionTools
from tools.memory import MemoryStore
from tools.doc_index import DocumentIndex
from tools.vm_control import VMControl
from tools import room as room_brain
from tools.email_tools import EmailTools
from tools.process_tools import ProcessManager
from tools.change_history import ChangeHistory
from tools.connectors import ConnectorStore, TEMPLATES as CONNECTOR_TEMPLATES, AUTH_TYPES
from tools.mcp_client import MCPManager, TEMPLATES as MCP_TEMPLATES
from tools.skills import SkillStore, install_starter_skills
from tools.research import ResearchEngine
from tools.rules import RuleStore
from tools.accounts import SEALED, AccountVault, reveal as accounts_reveal, seal as accounts_seal
from tools.user_actions import UserActionHub
from tools.vm_browser import VMBrowser
from tools.web_tools import _ddgs_class
from types import SimpleNamespace
from tools.docker_doctor import DockerDoctor
from tools.themes import ThemeStore
from tools.system_monitor import SystemMonitor, WINDOWS as IS_WINDOWS, NO_WINDOW
from tools.spotify import Spotify, SpotifyError
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from conversations import HERE, ConversationStore
from routines import RoutineScheduler

ROOT = Path(__file__).parent.parent

# ---------- Robustesse du processus ----------
# Sous Windows, la sortie redirigée vers logs\serveur.log est en cp1252 : un caractère hors de cette page
# (flèche, emoji…) faisait planter la requête qui l'écrivait. On force l'UTF-8 sans jamais lever d'erreur.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
# Un plantage « dur » (code natif) laisse enfin une trace : logs/plantage.log
try:
    import faulthandler
    (ROOT / "logs").mkdir(exist_ok=True)
    _crash_log = open(ROOT / "logs" / "plantage.log", "a", encoding="utf-8")
    faulthandler.enable(_crash_log)
except Exception:
    _crash_log = None
STARTED_AT = time.time()

CONFIG = yaml.safe_load((ROOT / "config.yaml").read_text(encoding="utf-8"))

# ---------- Réglages modifiés depuis l'interface (prioritaires sur config.yaml) ----------
# Stockés à part pour ne jamais réécrire config.yaml (et perdre ses commentaires).
# Données (mémoire, conversations, workspace...) : dossier choisi par l'utilisateur, sinon le projet (voir storage.py)
from storage import StorageManager, data_root  # noqa: E402
DATA = data_root(ROOT)
DATA.mkdir(parents=True, exist_ok=True)
SETTINGS_PATH = DATA / "memory" / "settings.json"
EDITABLE_SETTINGS = {
    # clé : (type, min, max)
    "model.roles.general": (str, None, None),
    "model.roles.coder": (str, None, None),
    "model.roles.vision": (str, None, None),
    "model.roles.embedding": (str, None, None),
    "model.temperature": (float, 0.0, 1.5),
    "model.think": (bool, None, None),
    "model.think_in_tasks": (bool, None, None),
    "model.auto_pick": (bool, None, None),
    "model.preload": (bool, None, None),       # charger le modèle dès l'ouverture de la fenêtre
    "model.performance.num_ctx": (int, 2048, 131072),
    "model.performance.num_predict": (int, 512, 65536),
    "sandbox.timeout_seconds": (int, 10, 3600),
    "sandbox.network_enabled": (bool, None, None),
    "sandbox.plugins_network": (bool, None, None),
    "autonomy.auto_recall_memory": (bool, None, None),
    "autonomy.resume_on_restart": (bool, None, None),
    "api.enabled": (bool, None, None),
    "api.key": (str, None, None),
    "chat.default_mode": (str, None, None),
    "chat.user_prompt": (str, None, None),
    "chat.self_check": (str, None, None),
    "search.provider": (str, None, None),
    "search.brave_key": (str, None, None),
    "search.tavily_key": (str, None, None),
    "search.searxng_url": (str, None, None),
    "search.default_depth": (str, None, None),
    "autonomy.allow_self_rules": (bool, None, None),
    "autonomy.allow_self_code": (bool, None, None),
    # Intelligence de l'IA (2026.12.12)
    "model.sampling.top_p": (float, 0.05, 1.0),
    "model.sampling.top_k": (int, 1, 200),
    "model.sampling.repeat_penalty": (float, 0.8, 1.6),
    "model.sampling.min_p": (float, 0.0, 0.5),
    "model.sampling.seed": (int, 0, 2_000_000_000),
    "chat.personality": (str, None, None),
    "chat.language": (str, None, None),
    "chat.emojis": (str, None, None),
    "agent.step_factor": (float, 0.5, 3.0),
    "agent.confirm_risky": (bool, None, None),
    "agent.auto_remember": (bool, None, None),
    "agent.show_sources": (bool, None, None),
    "agent.learn_from_corrections": (bool, None, None),
    "chat.followups": (bool, None, None),
    "agent.idle_training": (bool, None, None),
    "app.offline": (bool, None, None),
    "app.stop_on_close": (bool, None, None),
    "app.close_stop_ollama": (bool, None, None),
    "app.close_stop_docker": (bool, None, None),
    "update.mode": (str, None, None),
    "browser.pilot_model": (str, None, None),
    "vm.photos": (bool, None, None),          # photos d'avancement de la VM envoyées dans le chat
    "interface.effets": (str, None, None),     # auto | complets | legers
    "machine.reserve_gb": (str, None, None),   # mémoire laissée aux autres programmes : auto (4 Go) | 0 | 2 | 3 | 4 | 6 | 8 | 12
    "machine.tier": (str, None, None),         # auto | legere | standard | puissante | station
    "mobile.enabled": (bool, None, None),      # contrôle depuis le téléphone (port à part, chiffré) ; les droits sont rangés par téléphone
    "mobile.awake": (bool, None, None),        # pas de mise en veille tant qu'un téléphone est relié
    "challenges.model": (str, None, None),     # modèle des défis : « auto » = un modèle qui tient largement sur la carte
    "team.planner": (str, None, None),         # mode Équipe : modèle qui planifie (vide = le plus rapide)
    "team.reviewer": (str, None, None),        # mode Équipe : modèle qui relit (vide = le plus fort)
}
# Réglages numériques facultatifs : vides = « automatique » (le modèle garde ses valeurs conseillées)
OPTIONAL_NUM = {"model.sampling.top_p", "model.sampling.top_k", "model.sampling.repeat_penalty", "model.sampling.min_p",
                "model.sampling.seed"}
SETTING_CHOICES = {
    "chat.default_mode": ("rapide", "auto", "ultra"),
    "chat.self_check": ("off", "auto", "always"),
    "search.provider": ("auto", "duckduckgo", "brave", "tavily", "searxng"),
    "search.default_depth": ("rapide", "auto", "ultra"),
    "chat.personality": ("equilibre", "concis", "detaille", "pedagogue", "expert", "creatif", "amical", "direct"),
    "chat.language": ("auto", "francais"),
    "chat.emojis": ("auto", "non", "peu", "beaucoup"),
    "interface.effets": ("auto", "complets", "legers"),
    "machine.reserve_gb": ("auto", "0", "2", "3", "4", "6", "8", "12"),
    "machine.tier": ("auto", "legere", "standard", "puissante", "station"),
}
EMPTY_OK = {"team.planner", "team.reviewer", "chat.user_prompt", "api.key", "search.brave_key", "search.tavily_key", "search.searxng_url"}
SECRET_SETTINGS = {"search.brave_key", "search.tavily_key"}   # masqués dans l'interface
SETTINGS_MASK = "••••••••"
# Réglages que l'IA a le droit de changer elle-même (change_setting), si tu l'y autorises.
# Volontairement exclus : clés, API locale, accès internet de la sandbox, modèles installés.
AI_SETTINGS = {
    "model.temperature", "model.think", "model.think_in_tasks", "model.performance.num_ctx",
    "model.performance.num_predict", "chat.default_mode", "search.provider", "search.default_depth",
    "autonomy.auto_recall_memory", "sandbox.timeout_seconds", "model.sampling.top_p", "model.sampling.repeat_penalty",
    "chat.personality", "agent.step_factor",
}


def _get_path(cfg, key):
    for part in key.split("."):
        cfg = (cfg or {}).get(part) if isinstance(cfg, dict) else None
    return cfg


def _set_path(cfg, key, value):
    parts = key.split(".")
    for part in parts[:-1]:
        cfg = cfg.setdefault(part, {})
    cfg[parts[-1]] = value


SEALED_SETTINGS = {"search.brave_key", "search.tavily_key", "api.key"}      # scellés par Windows (DPAPI) dans settings.json


def _load_saved_settings() -> dict:
    try:
        data = json.loads(SETTINGS_PATH.read_text(encoding="utf-8"))
        return {k: accounts_reveal(v) if k in SEALED_SETTINGS else v for k, v in data.items() if k in EDITABLE_SETTINGS}
    except Exception:
        return {}


def _write_saved_settings(saved: dict) -> None:
    SETTINGS_PATH.parent.mkdir(parents=True, exist_ok=True)
    SETTINGS_PATH.write_text(json.dumps({k: accounts_seal(v) if k in SEALED_SETTINGS else v for k, v in saved.items()}, ensure_ascii=False, indent=2), encoding="utf-8")


for _key, _value in _load_saved_settings().items():
    _set_path(CONFIG, _key, _value)
try:      # clés enregistrées en clair avant la 2.0
    if any(v and not SEALED.match(str(v)) for k, v in json.loads(SETTINGS_PATH.read_text(encoding="utf-8")).items() if k in SEALED_SETTINGS):
        _write_saved_settings(_load_saved_settings())
except (OSError, ValueError):
    pass

model_roles = CONFIG["model"]["roles"]
llm = LLMClient(
    base_url=CONFIG["model"]["ollama_url"],
    model=model_roles.get("general"),
    temperature=CONFIG["model"]["temperature"],
    models=model_roles,
    performance=CONFIG["model"].get("performance", {}),
    think=CONFIG["model"].get("think"),
    think_in_tasks=CONFIG["model"].get("think_in_tasks"),
    keep_alive=CONFIG["model"].get("keep_alive"),
)
llm.sampling = {k: v for k, v in (CONFIG["model"].get("sampling") or {}).items() if v is not None}
# Réglages officiels par modèle (morceau du nom -> options Ollama), complétables dans config.yaml (model.presets)
llm.presets = {"qwen3.8": {"temperature": 1.0, "top_p": 0.95, "top_k": 20},
               **(CONFIG["model"].get("presets") or {})}
# Mémoire de travail réduite après un plantage du moteur (mémoire insuffisante) : gardée d'un lancement à l'autre
llm.ctx_path = DATA / "memory" / "contexte_modeles.json"
llm.app_version = (ROOT / "VERSION").read_text(encoding="utf-8").strip() if (ROOT / "VERSION").exists() else ""
llm.load_limits()
change_history = ChangeHistory(str(DATA / "memory" / "historique"), str(DATA / CONFIG["workspace_dir"]))
file_tools = FileTools(str(DATA / CONFIG["workspace_dir"]), history=change_history)
editor_files = FileTools(str(DATA / CONFIG["workspace_dir"]), history=change_history, source="toi (éditeur)")
web_tools = WebTools()
shell_tools = ShellTools(
    use_docker=CONFIG["sandbox"]["use_docker"],
    image=CONFIG["sandbox"]["image"],
    timeout=CONFIG["sandbox"]["timeout_seconds"],
    network_enabled=CONFIG["sandbox"]["network_enabled"],
    workspace_dir=str(DATA / CONFIG["workspace_dir"]),
    packages_dir=str(DATA / "_packages"),
    plugins_dir=str(DATA / CONFIG["plugins_dir"]),
    plugins_network=CONFIG["sandbox"].get("plugins_network", True),
)
plugins = PluginLoader(str(DATA / CONFIG["plugins_dir"]))
plugins.discover()
plugins.runner = shell_tools.run_plugin  # les plugins s'exécutent dans la sandbox, jamais dans le serveur
self_edit = SelfEditTools(str(ROOT), aliases={"plugins": DATA / CONFIG["plugins_dir"]})
tool_creator = ToolCreator(plugins)
vision_tools = VisionTools(llm, str(DATA / CONFIG["workspace_dir"]))
memory_store = MemoryStore(llm, str(DATA / CONFIG["memory_file"]))
doc_index = DocumentIndex(llm, str(DATA / "memory" / "documents.json"), str(DATA / CONFIG["workspace_dir"]))

VM_CFG = CONFIG.get("vm", {})
vm_control = VMControl(
    container_name=VM_CFG.get("container_name", "local-agent-vm"),
    image=VM_CFG.get("image", "local-agent-vm-desktop"),
    vnc_web_port=VM_CFG.get("vnc_web_port", 6080),
    vnc_raw_port=VM_CFG.get("vnc_raw_port", 5900),
    shared_dir=str(DATA / VM_CFG["shared_dir"]) if VM_CFG.get("shared_dir") else None,
    cdp_port=VM_CFG.get("browser_port", 9223),
    home_volume=VM_CFG.get("home_volume", "local-agent-vm-home"),
    memory=str(VM_CFG.get("memory", "") or ""),
    cpus=str(VM_CFG.get("cpus", "") or ""),
    gpu=bool(VM_CFG.get("gpu", False)),
    resolution=str(VM_CFG.get("resolution", "1600x900")),
)
rule_store = RuleStore(str(DATA / "memory" / "rules.json"), str(DATA / "memory" / "rules_journal.json"))
account_vault = AccountVault(str(DATA / "memory" / "accounts.json"))
user_actions = UserActionHub()
research_engine = ResearchEngine(lambda: CONFIG.get("search", {}), ddgs_factory=_ddgs_class)
vm_browser = VMBrowser(vm_control, account_vault)
from tools.user_profile import UserProfile
user_profile = UserProfile(DATA / "memory" / "user_profile.json")
from tools.browser_profiles import BrowserProfiles
browser_profiles = BrowserProfiles(DATA / "memory" / "browser_profiles.json", account_vault)
vm_browser.profiles = browser_profiles
from tools.account_capture import AccountCapture
account_capture = AccountCapture(vm_browser, account_vault, browser_profiles)
settings_api = SimpleNamespace(
    change=lambda key, value, reason="": ai_change_setting(key, value, reason),
    overview=lambda: ai_settings_overview(),
    allowed=lambda: bool(CONFIG.get("autonomy", {}).get("allow_self_rules", True)),
    default_mode=lambda: CONFIG.get("chat", {}).get("default_mode", "auto"),
    default_depth=lambda: CONFIG.get("search", {}).get("default_depth", "auto"),
    get=lambda key, default=None: _config_get(key, default),
)
email_tools = EmailTools(CONFIG.get("email"), DATA / "memory" / "email.json")
process_manager = ProcessManager(shell_tools)

agent = Agent(
    llm, file_tools, web_tools, shell_tools, plugins,
    self_edit_tools=self_edit,
    tool_creator=tool_creator,
    vision_tools=vision_tools,
    memory_store=memory_store,
    auto_recall_memory=CONFIG.get("autonomy", {}).get("auto_recall_memory", True),
    doc_index=doc_index,
    vm_control=vm_control,
    email_tools=email_tools,
    processes=process_manager,
    connectors=ConnectorStore(str(DATA / "memory" / "connectors.json")),
    mcp=MCPManager(str(DATA / "memory" / "mcp_servers.json"), str(ROOT / "logs")),
    skills=SkillStore(str(DATA / "skills")),
    research=research_engine,
    rules=rule_store,
    vault=account_vault,
    browser=vm_browser,
    user_actions=user_actions,
    settings_api=settings_api,
)
install_starter_skills(agent.skills)


def _install_builtin_skills(names=None) -> int:
    """Installe les skills intégrés (tous, ou ceux nommés) qui ne sont pas déjà là — jamais d'écrasement."""
    n = 0
    for sk in BUILTIN_SKILLS:
        if names is not None and sk["name"] not in names:
            continue
        if not agent.skills.get(sk["name"]):
            agent.skills.save(sk["name"], sk["description"], sk["body"])
            n += 1
    return n


# Nouveautés 2026.12.11 installées d'office une fois (supprimables ensuite)
_skills_marker = DATA / "memory" / ".skills_2026_12_11"
if not _skills_marker.exists():
    try:
        _install_builtin_skills({"navigateur-ia", "comparateur-prix", "ia-locale"})
        _skills_marker.parent.mkdir(parents=True, exist_ok=True)
        _skills_marker.write_text("ok", encoding="utf-8")
    except Exception:
        pass
autonomous_runner = AutonomousRunner(agent, tasks_dir=str(DATA / "tasks"),
                                     notes_dir=str(DATA / CONFIG["workspace_dir"] / "_taches"))
agent.autonomous_runner = autonomous_runner  # branché après coup (dépendance circulaire)


def _config_get(key: str, default=None):
    cur = CONFIG
    for part in key.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return default
        cur = cur[part]
    return cur


agent.config_get = _config_get


async def _llm_recover(text: str):
    await autonomous_runner._broadcast({"type": "ui_event", "action": "toast", "text": text, "kind": ""})
llm.on_recover = _llm_recover


async def _llm_down():
    from tools import ollama_run
    await asyncio.to_thread(ollama_run.start)
llm.on_down = _llm_down


def _engine_missing() -> bool:
    from tools import ollama_run
    return not ollama_run.exe()
llm.engine_missing = _engine_missing


async def _online_rescue(reason: str) -> bool:
    """Le moteur local ne répond pas : la réponse peut-elle venir d'un service gratuit en ligne ?"""
    if getattr(llm, "offline_check", None) and llm.offline_check():
        return False
    mode = api_models.mode()
    if mode in ("tout", "eu"):
        await _llm_recover("Le moteur de ton PC ne répond pas : je réponds en ligne pour cette fois.")
        return True
    if not mode:
        await autonomous_runner._broadcast({"type": "ui_event", "action": "cloud_ask", "reason": reason[:300]})
    return False
llm.online_rescue = _online_rescue
user_actions.broadcast = autonomous_runner._broadcast  # cartes « à toi de jouer » dans toutes les fenêtres
system_monitor = SystemMonitor(ROOT, DATA / "memory" / "systeme.json", CONFIG["model"].get("ollama_url", "http://127.0.0.1:11434"))
agent.system = system_monitor
spotify = Spotify(DATA / "memory" / "spotify.json",
                  f"http://127.0.0.1:{CONFIG['server'].get('port', 8787)}/spotify/callback")
agent.spotify = spotify
docker_doctor = DockerDoctor(ROOT)
agent.docker_doctor = docker_doctor
theme_store = ThemeStore(DATA / "memory" / "themes.json")
agent.themes = theme_store
marketplace = Marketplace(agent.mcp, agent.skills, plugins, tool_creator, DATA / "memory" / "marketplace_cache.json",
                          DATA / CONFIG["workspace_dir"], PLUGIN_CATALOG, INTEGRATIONS, BUILTIN_SKILLS)
marketplace.connectors = agent.connectors
agent.marketplace = marketplace
logos = LogoCache(DATA / "memory" / "logos")
autonomous_runner.resume_unfinished_on_boot(CONFIG.get("autonomy", {}).get("resume_on_restart", True))

# Les routines ont leur propre fichier, hors du dossier des tâches (une ancienne version les y rangeait)
_old_routines = DATA / "tasks" / "routines.json"
_routines_path = DATA / "memory" / "routines.json"
if _old_routines.exists() and not _routines_path.exists():
    _routines_path.parent.mkdir(parents=True, exist_ok=True)
    _old_routines.replace(_routines_path)
routine_scheduler = RoutineScheduler(autonomous_runner, str(_routines_path))
agent.routines = routine_scheduler

conversations = ConversationStore(str(DATA / "conversations"))

def _retire_kallen():
    """Le bot Discord (Kallen) a été retiré du projet. Si une ancienne installation l'a encore (mise à jour faite
    par l'ancien programme de mise à jour), son dossier est retiré ici ; son .env est mis de côté, jamais supprimé."""
    kdir = ROOT / "kallen"
    if not (kdir / "package.json").exists():
        return
    try:
        env = kdir / ".env"
        if env.exists():
            dest = ROOT / "_mises_a_jour" / "kallen.env.sauvegarde"
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(env, dest)
        shutil.rmtree(kdir, ignore_errors=True)
        (DATA / "memory" / "kallen.json").unlink(missing_ok=True)
        print("[Nettoyage] Ancien dossier kallen retiré (le .env est dans _mises_a_jour).")
    except Exception as exc:
        print(f"[Nettoyage] kallen non retiré : {exc}")


async def start_background_services():
    # Réserve de fils plus large : les appels lents (Docker, réseau, disque) ne doivent jamais affamer
    # le reste de l'interface. Chaque étape est isolée : une erreur n'empêche plus le serveur de démarrer.
    from concurrent.futures import ThreadPoolExecutor
    asyncio.get_running_loop().set_default_executor(ThreadPoolExecutor(max_workers=64, thread_name_prefix="agent"))
    try:
        import anyio.to_thread
        anyio.to_thread.current_default_thread_limiter().total_tokens = 64
    except Exception:
        pass
    asyncio.create_task(_watch_wsl())
    asyncio.create_task(_idle_training_loop())
    asyncio.create_task(_close_watch_loop())
    asyncio.create_task(_reminders_loop())
    asyncio.create_task(_updates_loop())
    asyncio.create_task(asyncio.to_thread(pycomp_mod.resume_chromium, Path(sys.executable), ROOT))
    asyncio.create_task(_adapt_machine_loop())
    asyncio.create_task(_memory_guard_loop())
    for label, step in (("nettoyage", lambda: asyncio.to_thread(_retire_kallen)),):
        try:
            await step()
        except Exception as e:
            _log_startup(label, e)
    for label, fn in (("nouveau nom NoctysAI", _migrate_name),
                      ("limite mémoire de Docker", _cap_wsl_memory),
                      ("auto-modifications", self_edit.startup_ok),
                      ("routines", routine_scheduler.start),
                      # Les tâches sans limite reprennent toutes seules depuis leur carnet de bord
                      ("reprise des tâches", autonomous_runner.start_pending_resumes)):
        try:
            fn()
        except Exception as e:
            _log_startup(label, e)


async def _watch_wsl():
    """Au démarrage : si Docker ne répond pas et que WSL est bloqué (cause de « DockerDesktop/Wsl/CommandTimedOut »),
    on le signale tout de suite avec le bon bouton, au lieu de laisser Docker échouer en silence."""
    if not IS_WINDOWS:
        return
    await asyncio.sleep(75)
    if await asyncio.to_thread(_docker_up):
        return
    def probe():
        t0 = time.time()
        try:
            r = subprocess.run(["wsl", "--version"], capture_output=True, timeout=15, creationflags=NO_WINDOW)
            return r.returncode, time.time() - t0
        except subprocess.TimeoutExpired:
            return 124, 15.0
        except Exception:
            return 0, 0.0
    code, took = await asyncio.to_thread(probe)
    if code == 124 or took > 6:
        await autonomous_runner._broadcast({"type": "ui_event", "action": "toast", "kind": "error",
                                            "text": "WSL est bloqué (c'est l'erreur Docker « Wsl/CommandTimedOut »). Contrôle → "
                                                    "Réparer Docker → « Réparer WSL », ou double-clic sur reparer_wsl.bat."})


def _migrate_name():
    """L'app s'appelle maintenant NoctysAI : on remplace les anciens raccourcis « Agent IA » (bureau, menu
    Démarrer) par les nouveaux, une seule fois, puis on retire l'ancien lanceur."""
    if sys.platform != "win32":
        return
    old_vbs = ROOT / "Agent IA.vbs"
    desktop = Path(os.environ.get("USERPROFILE", "")) / "Desktop" / "Agent IA.lnk"
    programs = Path(os.environ.get("APPDATA", "")) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Agent IA.lnk"
    if not (old_vbs.exists() or desktop.exists() or programs.exists()):
        return
    script = ROOT / "outils" / "creer_raccourci.ps1"
    if script.exists():
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script), str(ROOT)],
                       capture_output=True, timeout=60, creationflags=NO_WINDOW)
    if (ROOT / "NoctysAI.vbs").exists():
        old_vbs.unlink(missing_ok=True)


def _log_startup(label: str, exc: Exception):
    import traceback
    msg = f"[Démarrage] {label} : {exc}"
    print(msg, file=sys.stderr)
    try:
        with open(ROOT / "logs" / "plantage.log", "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n" + traceback.format_exc() + "\n")
    except Exception:
        pass


async def stop_local_processes():
    # Sans Docker, les programmes sont des sous-processus : on ne les laisse pas orphelins
    if not shell_tools.use_docker:
        process_manager.stop_all()


@asynccontextmanager
async def lifespan(_app):
    # « lifespan » plutôt que @app.on_event, déprécié par FastAPI. Attention : avec lui, @app.on_event n'est plus JAMAIS appelé,
    # sans aucun message. Tout ce qui démarre avec NoctysAI passe donc par @on_start et @on_stop.
    await start_background_services()
    for fn in _ON_START:
        try:
            await fn()
        except Exception as e:  # noqa: BLE001
            _log_startup(fn.__name__, e)
    yield
    for fn in _ON_STOP:
        try:
            await asyncio.wait_for(fn(), 5)
        except Exception as e:  # noqa: BLE001
            _log_startup(fn.__name__, e)
    await stop_local_processes()
    agent.mcp.stop_all()
    await vm_browser.close()


_ON_START: list = []
_ON_STOP: list = []


def on_start(fn):
    """Fonction async lancée au démarrage du serveur (isolée : une erreur n'empêche pas les autres)."""
    _ON_START.append(fn)
    return fn


def on_stop(fn):
    _ON_STOP.append(fn)
    return fn


app = FastAPI(lifespan=lifespan)


@app.exception_handler(Exception)
async def _any_error(request: Request, exc: Exception):
    # Une erreur imprévue renvoie un message lisible (au lieu d'une page vide) et reste dans le journal
    if isinstance(exc, ModuleNotFoundError):
        from tools.py_components import missing_hint
        hint = missing_hint(str(exc))
        if hint:
            return JSONResponse({"error": hint.replace("COMPOSANT MANQUANT : ", ""), "component_missing": True}, status_code=424)
    _log_startup(f"{request.method} {request.url.path}", exc)
    return JSONResponse({"error": f"Erreur interne ({type(exc).__name__}) : {str(exc)[:300]}"}, status_code=500)


def _interfaces() -> int:
    """Fenêtres de l'interface ouvertes sur ce PC (les téléphones n'en sont pas)."""
    return sum(1 for x in autonomous_runner.subscribers if not getattr(x, "phone", None))


@app.get("/health")
def health():
    """Battement de cœur : l'interface et le superviseur vérifient que le serveur répond."""
    if APP_STATE["closing"]:      # qui rouvre NoctysAI pendant sa fermeture attend qu'elle soit finie (outils/app.py)
        return JSONResponse({"ok": False, "closing": True, "pid": os.getpid()}, status_code=503)
    return {"ok": True, "pid": os.getpid(), "uptime": round(time.time() - STARTED_AT, 1),
            "version": (ROOT / "VERSION").read_text(encoding="utf-8").strip() if (ROOT / "VERSION").exists() else "",
            "running": BOOT_VERSION, "routes": len(app.routes), "interfaces": _interfaces(),   # « running » : la version réellement chargée en mémoire
            "release": (ROOT / "RELEASE").read_text(encoding="utf-8").strip() if (ROOT / "RELEASE").exists() else ""}


BOOT_VERSION = (ROOT / "VERSION").read_text(encoding="utf-8").strip() if (ROOT / "VERSION").exists() else ""

app.mount("/static", StaticFiles(directory=str(ROOT / "static")), name="static")


@app.post("/app/opening")
def app_opening():
    """NoctysAI.exe va afficher l'interface : la fermeture automatique attend. Trop tard si elle a déjà commencé."""
    if APP_STATE["closing"]:
        return JSONResponse({"closing": True}, status_code=503)
    APP_STATE.update(page_at=time.time(), no_ui_since=None)
    return {"ok": True}


@app.get("/")
def index():
    APP_STATE.update(page_at=time.time(), no_ui_since=None)      # la page se charge : elle n'est pas encore reliée, mais elle est ouverte
    return FileResponse(str(ROOT / "static" / "index.html"))


@app.get("/config")
def get_config():
    return {
        "theme": CONFIG["ui"]["default_theme"],
        "models": model_roles,
        "active_role": llm.active_role,
    }


# ---------- Statut live (pour les indicateurs du bandeau du haut) ----------

@app.get("/status")
async def status():
    ollama_ok = await llm.is_reachable()
    docker_ok = await asyncio.to_thread(lambda: shell_tools.use_docker)  # peut interroger Docker : hors boucle
    return {
        "ollama": ollama_ok,
        "docker": docker_ok,
        "sandbox_mode": shell_tools.docker_state(),
        "active_model_role": llm.active_role,
        "active_model_name": llm.resolve_model(),
        "learning_active": autonomous_runner.is_learning_active(),
        "loaded_models": await _loaded_models_safe() if ollama_ok else [],
        "last_stats": llm.last_stats,
    }


# ---------- Réglages ----------

def _apply_settings_live():
    agent.web_pilot_model = _config_get("browser.pilot_model", "") or None
    """Applique les réglages aux objets déjà créés : pas besoin de redémarrer."""
    m = CONFIG["model"]
    llm.temperature = float(m.get("temperature", 0.6))
    llm.think = m.get("think")
    llm.think_in_tasks = m.get("think_in_tasks")
    llm.performance = dict(m.get("performance", {}))
    llm.sampling = {k: v for k, v in (m.get("sampling") or {}).items() if v is not None}
    llm.models.update(m.get("roles", {}))
    llm.model = llm.models.get("general", llm.model)
    shell_tools.timeout = int(CONFIG["sandbox"].get("timeout_seconds", 120))
    shell_tools.network_enabled = bool(CONFIG["sandbox"].get("network_enabled", False))
    shell_tools.plugins_network = bool(CONFIG["sandbox"].get("plugins_network", True))
    agent.auto_recall_memory = bool(CONFIG.get("autonomy", {}).get("auto_recall_memory", True))


@app.get("/settings")
async def get_settings():
    try:
        installed = [m["name"] for m in await llm.list_models()]
    except Exception:
        installed = []
    values = {k: _get_path(CONFIG, k) for k in EDITABLE_SETTINGS}
    for k in SECRET_SETTINGS:
        values[k] = SETTINGS_MASK if values.get(k) else ""
    return {"values": values, "installed_models": installed, "choices": SETTING_CHOICES,
            "ai_settings": sorted(AI_SETTINGS)}


def apply_settings(payload: dict, author: str = "toi", reason: str = "") -> dict:
    """Valide, enregistre et applique des réglages (depuis l'interface, ou depuis l'IA elle-même)."""
    saved = _load_saved_settings()
    errors, changed = [], []
    for key, raw in (payload or {}).items():
        if key not in EDITABLE_SETTINGS:
            errors.append(f"Réglage inconnu : {key}")
            continue
        if key in SECRET_SETTINGS and raw == SETTINGS_MASK:
            continue  # champ laissé masqué : on garde la clé existante
        if key in OPTIONAL_NUM and (raw is None or str(raw).strip().lower() in ("", "auto")):
            if _get_path(CONFIG, key) is not None:
                parent = _get_path(CONFIG, key.rsplit(".", 1)[0])
                if isinstance(parent, dict):
                    parent.pop(key.rsplit(".", 1)[1], None)
                changed.append(key)
            saved.pop(key, None)
            continue
        kind, lo, hi = EDITABLE_SETTINGS[key]
        try:
            value = raw if kind is bool and isinstance(raw, bool) else kind(raw)
            if kind is bool and not isinstance(raw, bool):
                value = str(raw).lower() in ("1", "true", "oui", "on")
            if kind is str:
                value = value.strip()
                if key == "chat.user_prompt":
                    value = value[:4000]
                if not value and key not in EMPTY_OK:
                    raise ValueError("vide")
                if key in SETTING_CHOICES and value not in SETTING_CHOICES[key]:
                    raise ValueError("choix possibles : " + ", ".join(SETTING_CHOICES[key]))
            if lo is not None and not (lo <= value <= hi):
                raise ValueError(f"doit être entre {lo} et {hi}")
        except (TypeError, ValueError) as e:
            errors.append(f"{key} : valeur invalide ({e})")
            continue
        old = _get_path(CONFIG, key)
        saved[key] = value
        _set_path(CONFIG, key, value)
        if old != value:
            changed.append(key)
            if key not in SECRET_SETTINGS:
                rule_store.log({"kind": "setting", "author": author, "key": key, "old": old, "new": value, "reason": reason})
    _write_saved_settings(saved)
    _apply_settings_live()
    if "app.stop_on_close" in changed:      # la fenêtre (NoctysAI.exe) le lit dans lancement.json
        _launch_prefs(fermer="arreter" if _config_get("app.stop_on_close", True) else "arriere_plan")
    return {"result": "Réglages enregistrés et appliqués." if not errors else "Enregistré, sauf : " + " ; ".join(errors),
            "errors": errors, "changed": changed}


@app.post("/settings")
def save_settings(payload: dict):
    return apply_settings(payload or {}, "toi")


def ai_change_setting(key: str, value, reason: str = "") -> str:
    if not CONFIG.get("autonomy", {}).get("allow_self_rules", True):
        return "L'utilisateur a désactivé l'auto-modification (Réglages → Règles de l'IA)."
    if key not in AI_SETTINGS:
        return f"Réglage non modifiable par toi : {key}. Modifiables : {', '.join(sorted(AI_SETTINGS))}"
    r = apply_settings({key: value}, "IA", reason)
    if r["errors"]:
        return r["errors"][0]
    return f"Réglage {key} = {_get_path(CONFIG, key)!r} (appliqué tout de suite)." if r["changed"] else "Aucun changement (déjà cette valeur)."


def ai_settings_overview() -> str:
    lines = [f"- {k} = {_get_path(CONFIG, k)!r}" + (f"  (choix : {', '.join(SETTING_CHOICES[k])})" if k in SETTING_CHOICES else "")
             for k in sorted(AI_SETTINGS)]
    allowed = CONFIG.get("autonomy", {}).get("allow_self_rules", True)
    return ("Réglages que tu peux changer avec change_setting" + ("" if allowed else " (DÉSACTIVÉ par l'utilisateur)")
            + " :\n" + "\n".join(lines))


@app.post("/settings/reset")
def reset_settings():
    SETTINGS_PATH.unlink(missing_ok=True)
    base = yaml.safe_load((ROOT / "config.yaml").read_text(encoding="utf-8"))
    for key in EDITABLE_SETTINGS:
        _set_path(CONFIG, key, _get_path(base, key))
    _apply_settings_live()
    return {"result": "Réglages remis à ceux de config.yaml."}


# ---------- Arrêt complet depuis l'interface ----------

@app.post("/system/shutdown")
async def system_shutdown(payload: dict | None = None):
    """Le bouton ⏻ de l'interface : arrête proprement l'IA et libère la mémoire.
    Les tâches sans limite en cours reprendront toutes seules au prochain lancement."""
    payload = payload or {}
    if APP_STATE["closing"]:
        return {"result": "NoctysAI est déjà en train de se fermer."}
    APP_STATE["closing"], since, done = True, time.time(), []
    asyncio.get_running_loop().call_later(50, lambda: os._exit(0))      # quoi qu'il arrive, elle finit par se fermer

    async def programs():
        await asyncio.to_thread(process_manager.stop_all)
        done.append("programmes arrêtés")

    async def vm():
        if await asyncio.to_thread(vm_control.is_running):
            await asyncio.to_thread(vm_control.stop)
            done.append("VM arrêtée")

    async def model():
        if await llm.unload_models():
            done.append("modèle retiré de la mémoire")

    async def links():
        await asyncio.to_thread(agent.mcp.stop_all)
        await vm_browser.close()
    # Tout en même temps, et rien ne peut bloquer la fermeture
    await asyncio.gather(*(asyncio.wait_for(f(), 20) for f in (programs, vm, model, links)), return_exceptions=True)
    # Personnage du bureau, défis en cours, mode contrôle du PC : tout s'arrête aussi
    try:
        p = DESK.get("proc")
        if p and p.poll() is None:
            p.terminate(); done.append("personnage du bureau fermé")
    except Exception:
        pass
    try:
        challenges.stop()
        pc_actions.control(False)
    except Exception:
        pass
    try:
        if discord_bot.task and not discord_bot.task.done():
            await discord_bot.stop(); done.append("bot Discord arrêté")
        if telegram_bot.running():
            await telegram_bot.stop(); done.append("bot Telegram arrêté")
    except Exception:
        pass
    # Fermeture totale : le script d'arrêt (Windows) attend que ce serveur se ferme, puis ferme
    # tout le reste (programmes lancés, conteneurs, fenêtre de l'IA, Ollama, Docker Desktop).
    script = ROOT / "outils" / "arret.ps1"
    # La fenêtre qui se ferme demande de tout arrêter : ce sont les réglages « … y compris Ollama », « … y compris Docker Desktop » qui décident
    window = bool(payload.get("fenetre"))
    stop_ollama = bool(payload.get("stop_ollama", True)) and (not window or bool(_config_get("app.close_stop_ollama", True)))
    stop_docker = bool(payload.get("stop_docker", True)) and (not window or bool(_config_get("app.close_stop_docker", True)))
    if sys.platform == "win32" and script.exists() and not payload.get("skip_script"):
        args = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden",
                "-File", str(script), "-FromApp", "-WaitPid", str(os.getpid()), "-Since", str(int(since))]
        if not stop_ollama:
            args.append("-KeepOllama")
        if not stop_docker:
            args.append("-KeepDocker")
        if not payload.get("close_window", True):
            args.append("-KeepWindow")
        try:
            (ROOT / "logs").mkdir(exist_ok=True)
            (ROOT / "logs" / "fermeture").write_text(str(int(since)), encoding="utf-8")      # le script prend le relais dans une seconde (outils/app.py → closing)
            # Surtout pas DETACHED_PROCESS (0x8) : sans console du tout, PowerShell s'arrête aussitôt, sans rien exécuter et sans erreur
            flags, void = 0x00000200 | 0x08000000, subprocess.DEVNULL  # NEW_PROCESS_GROUP | NO_WINDOW
            subprocess.Popen(args, creationflags=flags, close_fds=True, stdin=void, stdout=void, stderr=void)
            done.append("fermeture de tout le reste lancée")
        except Exception as e:
            done.append(f"script d'arrêt impossible ({e})")
    elif stop_ollama and sys.platform == "win32":
        for exe in ("ollama app.exe", "ollama.exe"):
            subprocess.run(["taskkill", "/IM", exe, "/F"], capture_output=True, timeout=30)
        done.append("Ollama fermé")
    # On laisse le temps à la réponse de partir, puis on quitte
    asyncio.get_running_loop().call_later(0.8, lambda: os._exit(0))
    return {"result": "L'IA est arrêtée (" + ", ".join(done or ["rien à arrêter"]) + ")."}


async def _loaded_models_safe():
    try:
        return await llm.loaded_models()
    except Exception:
        return []


@app.post("/model/switch")
def switch_model(payload: dict):
    role = payload.get("role", "").strip()
    return {"result": llm.set_active_role(role)}


# ---------- Mode apprentissage libre ----------

LEARNING_CFG = CONFIG.get("learning_mode", {})


@app.get("/learning/status")
def learning_status():
    active = autonomous_runner.is_learning_active()
    task = autonomous_runner.get_task("learning_mode")
    return {
        "active": active,
        "started_at": task.get("started_at") if task else None,
        "cycles_logged": len(task.get("log", [])) if task else 0,
    }


@app.post("/learning/start")
async def learning_start(payload: dict | None = None):
    focus = (payload or {}).get("focus")
    state = autonomous_runner.start_learning_mode(
        focus=focus if isinstance(focus, str) else None,
        max_steps=LEARNING_CFG.get("max_steps", 100000),
        time_budget_seconds=LEARNING_CFG.get("time_budget_seconds", 2592000),
        cycle_pause_seconds=LEARNING_CFG.get("cycle_pause_seconds", 2),
        infinite=LEARNING_CFG.get("infinite", True),
    )
    return state


@app.get("/learning/journal")
def learning_journal():
    j = autonomous_runner.learning_journal()
    return {"focus": j.get("focus", ""), "topics": list(reversed(j.get("topics", [])))[:200], "count": len(j.get("topics", []))}


@app.post("/learning/focus")
def learning_focus(payload: dict):
    return autonomous_runner.set_learning_focus(str((payload or {}).get("focus", "")))


@app.post("/tasks/{task_id}/message")
async def task_message(task_id: str, payload: dict):
    text = str((payload or {}).get("text", "")).strip()
    if not text:
        return {"error": "Message vide."}
    return autonomous_runner.send_message(task_id, text)


@app.post("/learning/stop")
async def learning_stop():
    ok = autonomous_runner.stop_learning_mode()
    return {"stopped": ok}


@app.get("/learning/log", response_class=PlainTextResponse)
def learning_log():
    log_path = DATA / CONFIG["workspace_dir"] / "learning_log.md"
    if not log_path.exists():
        return "(Aucune entrée pour l'instant — démarre le mode apprentissage pour commencer.)"
    return log_path.read_text(encoding="utf-8", errors="replace")


# ---------- Programmes longue durée ----------

@app.get("/processes")
def list_processes():
    return process_manager.list_processes()


@app.get("/processes/{process_id}/logs", response_class=PlainTextResponse)
async def process_logs(process_id: str, lines: int = 80):
    return await asyncio.to_thread(process_manager.process_logs, process_id, lines)


@app.post("/processes/{process_id}/stop")
async def stop_process(process_id: str):
    return {"result": await asyncio.to_thread(process_manager.stop_process, process_id)}


# ---------- Tâches de fond ----------

@app.get("/tasks")
def list_tasks():
    return autonomous_runner.list_tasks()


@app.post("/tasks/start")
async def start_task(payload: dict):
    goal = payload.get("goal", "").strip()
    if not goal:
        return {"error": "goal manquant"}
    task_id = payload.get("task_id") or f"task_{int(time.time() * 1000)}"
    start_at = float(payload.get("start_at") or 0)
    if start_at > time.time() + 30:
        return autonomous_runner.schedule_task(task_id, goal, start_at, infinite=bool(payload.get("infinite", False)))
    return autonomous_runner.start_task(task_id, goal, infinite=bool(payload.get("infinite", False)))


@app.delete("/tasks/{task_id}")
async def delete_task(task_id: str):
    return autonomous_runner.delete_task(task_id)


@app.post("/tasks/clear")
async def clear_tasks():
    return autonomous_runner.clear_finished()


@app.get("/tasks/{task_id}/events")
def task_events(task_id: str, limit: int = 200):
    return autonomous_runner.events(task_id, max(10, min(1000, int(limit))))


@app.post("/tasks/{task_id}/resume")
async def resume_task(task_id: str):
    return autonomous_runner.resume_task(task_id)


@app.get("/tasks/{task_id}/notebook", response_class=PlainTextResponse)
def task_notebook(task_id: str):
    return autonomous_runner.read_notebook(task_id) or "(Pas encore de carnet : il s'écrit après les premières dizaines d'étapes.)"


@app.post("/tasks/{task_id}/stop")
async def stop_task(task_id: str):
    ok = autonomous_runner.stop_task(task_id)
    return {"stopped": ok}


# ---------- Plugins ----------

@app.get("/plugins")
def list_plugins():
    found = plugins.discover()
    return found


@app.post("/plugins/install")
async def install_plugin(payload: dict):
    repo_url = payload.get("repo_url", "").strip()
    if not repo_url:
        return {"error": "repo_url manquant"}
    result = await asyncio.to_thread(plugins.install_from_github, repo_url)
    return {"result": result}


# ---------- Mémoire ----------

@app.get("/memory")
def list_memory():
    return memory_store.list_all()


@app.post("/memory/remember")
async def remember_endpoint(payload: dict):
    text = payload.get("text", "").strip()
    if not text:
        return {"error": "text manquant"}
    result = await memory_store.remember(text, payload.get("tags", ""))
    return {"result": result}


@app.post("/memory/{entry_id}")
async def update_memory(entry_id: str, payload: dict):
    p = payload or {}
    return await memory_store.update(entry_id, p.get("text"), p.get("tags"), p.get("pinned"))


@app.delete("/memory/{entry_id}")
def delete_memory(entry_id: str):
    return {"result": memory_store.delete(entry_id)}


# ---------- Documents indexés (RAG) ----------

@app.get("/documents")
def list_documents():
    return doc_index.list_sources()


@app.post("/documents/index")
async def index_document_endpoint(payload: dict):
    path = payload.get("path", "").strip()
    if not path:
        return {"error": "path manquant"}
    result = await doc_index.index_document(path)
    return {"result": result}


@app.delete("/documents/{source:path}")
def delete_document(source: str):
    return {"result": doc_index.delete_source(source)}


# ---------- Auto-modification / code ----------

@app.get("/code/files")
def code_files():
    return {"files": self_edit.list_own_code().splitlines()}


@app.get("/code/changelog", response_class=PlainTextResponse)
def code_changelog():
    return self_edit.get_changelog()


@app.get("/selfedit/history")
def selfedit_history():
    return {"items": self_edit.history(), "enabled": bool(CONFIG.get("autonomy", {}).get("allow_self_code", True)),
            "pending": len(self_edit._pending())}


@app.get("/selfedit/diff", response_class=PlainTextResponse)
def selfedit_diff(backup: str, path: str):
    return self_edit.diff(backup, path)


@app.post("/selfedit/rollback")
async def selfedit_rollback(payload: dict):
    p = payload or {}
    return {"result": await asyncio.to_thread(self_edit.rollback, str(p.get("backup", "")), str(p.get("path", "")))}


@app.post("/selfedit/restart")
async def selfedit_restart():
    return {"result": await asyncio.to_thread(self_edit.restart_server)}


@app.get("/code/file")
def code_file(path: str):
    return {"path": path, "content": self_edit.read_own_file(path)}


# ---------- Bibliothèque des langages de la sandbox ----------
from tools import languages as lang_lib  # noqa: E402

_lang_job: dict = {"status": "idle", "log": []}
_lang_versions: dict = {"at": 0, "versions": {}}


def _lang_rebuild():
    """Reconstruit l'image de la sandbox avec les langages choisis (fil à part, journal en direct)."""
    job = {"status": "running", "log": ["Préparation de la liste des langages…"], "started": time.time()}
    _lang_job.clear()
    _lang_job.update(job)
    try:
        plan = lang_lib.sync(ROOT)
        _lang_job["log"].append(f"{len(plan['apt'])} paquet(s) système, {len(plan['npm'])} paquet(s) Node.")
        p = subprocess.Popen(["docker", "build", "--progress=plain", "-t", shell_tools.image, str(ROOT / "sandbox")],
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                             errors="replace", creationflags=NO_WINDOW)
        deadline = time.time() + 3600
        for line in p.stdout:
            line = line.rstrip()
            if line:
                _lang_job["log"].append(line[-300:])
                del _lang_job["log"][:-300]
            if time.time() > deadline:
                p.kill()
                break
        code = p.wait(timeout=30)
        _lang_job["status"] = "done" if code == 0 else "error"
        _lang_job["log"].append("Sandbox reconstruite : les langages sont prêts." if code == 0
                                else f"La construction a échoué (code {code}). Les langages déjà là restent utilisables.")
        if code == 0:
            _lang_versions["at"] = 0
            try:
                from tools.docker_doctor import save_built_hash, context_hash
                save_built_hash(ROOT, shell_tools.image, context_hash(ROOT / "sandbox"))
            except Exception:
                pass
    except FileNotFoundError:
        _lang_job.update({"status": "error"})
        _lang_job["log"].append("Docker n'est pas installé : les langages ne peuvent pas être ajoutés à la sandbox.")
    except Exception as e:  # noqa: BLE001
        _lang_job.update({"status": "error"})
        _lang_job["log"].append(f"Erreur : {e}")
    _lang_job["ended"] = time.time()


@app.get("/languages")
def languages_list():
    chosen = set(lang_lib.selected(ROOT))
    items = [{**{k: l.get(k) for k in ("id", "name", "logo", "group", "ext", "builtin", "default")},
              "selected": l["id"] in chosen, "packages": l.get("apt", []) + l.get("npm", []),
              "version": _lang_versions["versions"].get(l["id"], "")} for l in lang_lib.catalog(ROOT)]
    return {"items": items, "job": {k: v for k, v in _lang_job.items() if k != "log"} | {"log": _lang_job.get("log", [])[-14:]},
            "docker": shell_tools.want_docker, "checked_at": _lang_versions["at"]}


@app.post("/languages")
async def languages_save(payload: dict):
    ids = [str(i) for i in (payload.get("selected") or [])]
    chosen = await asyncio.to_thread(lang_lib.save, ids, ROOT)
    if payload.get("rebuild", True):
        if _lang_job.get("status") == "running":
            return {"result": "Choix enregistré. Une construction est déjà en cours.", "selected": chosen}
        if not await asyncio.to_thread(_docker_up):
            return {"result": "Choix enregistré. Docker ne répond pas : la sandbox sera reconstruite quand il sera "
                              "prêt (« Réparer Docker » ou prochain lancement).", "selected": chosen, "docker_down": True}
        import threading
        threading.Thread(target=_lang_rebuild, daemon=True, name="langages").start()
        return {"result": "Installation des langages lancée (quelques minutes).", "selected": chosen, "building": True}
    return {"result": "Choix enregistré.", "selected": chosen}


@app.post("/languages/check")
async def languages_check():
    """Vérifie dans la sandbox quelles versions sont vraiment installées."""
    known = lang_lib.by_id(ROOT)
    ids = lang_lib.selected(ROOT)
    script = "; ".join(f"printf '%s\\t' {i}; ({known[i]['check']}) 2>/dev/null | head -1 || echo; echo"
                       for i in ids if known[i].get("check"))
    out = await asyncio.to_thread(shell_tools.run_shell, script)
    versions = {}
    for line in out.splitlines():
        if "\t" in line:
            k, v = line.split("\t", 1)
            if k in known:
                versions[k] = v.strip()[:60] or "absent"
    _lang_versions.update({"at": time.time(), "versions": versions})
    return {"versions": versions}


# ---------- Machine virtuelle ----------

@app.get("/vm/status")
async def vm_status():
    return await asyncio.to_thread(vm_control.status)


@app.post("/vm/start")
async def vm_start():
    # Docker arrêté : message clair et bouton « Réparer Docker » plutôt que l'erreur brute du moteur
    if not await asyncio.to_thread(_docker_up):
        return {"error": "Docker Desktop ne répond pas : la machine virtuelle ne peut pas démarrer. "
                         "Clique sur « Réparer Docker » : je le démarre, je vérifie WSL et je construis ce qui manque.",
                "docker_down": True}
    # Image absente : on la construit tout de suite (journal en direct dans l'onglet), puis la page relance
    if vm_control.build_job.get("status") == "running":
        return {"building": True, "result": "Construction du bureau virtuel en cours…"}
    if not await asyncio.to_thread(vm_control._image_id):
        vm_control.build_image()
        return {"building": True, "result": "Première utilisation : je construis le bureau virtuel (10 à 20 min). "
                                            "Il démarrera tout seul à la fin."}
    r = await asyncio.to_thread(vm_control.start)
    if r.startswith("Erreur"):
        return {"error": r}
    return {"result": r}


@app.post("/vm/build")
async def vm_build():
    if not await asyncio.to_thread(_docker_up):
        return {"error": "Docker Desktop ne répond pas.", "docker_down": True}
    return {"result": "Construction lancée.", "build": vm_control.build_image()["status"]}


@app.get("/docker/diagnose")
async def docker_diagnose():
    return await asyncio.to_thread(docker_doctor.diagnose)


@app.get("/docker/repair")
def docker_repair_status():
    return docker_doctor.job


@app.post("/docker/repair")
async def docker_repair(payload: dict | None = None):
    if docker_doctor.job.get("status") == "running":
        return {"result": "Réparation déjà en cours."}
    asyncio.create_task(docker_doctor.repair(build=(payload or {}).get("build", True)))
    return {"result": "Réparation de Docker lancée."}


@app.post("/docker/wsl-repair")
async def docker_wsl_repair(request: Request):
    """Erreur Docker « Wsl/CommandTimedOut » : débloque WSL (autorisation administrateur). Réservé à l'interface."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    if docker_doctor.job.get("status") == "running":
        return {"result": "Une opération Docker est déjà en cours."}
    asyncio.create_task(docker_doctor.repair_wsl())
    return {"result": "Réparation de WSL lancée : accepte la fenêtre d'autorisation de Windows."}


@app.post("/docker/reinstall")
async def docker_reinstall(request: Request, payload: dict | None = None):
    """Désinstalle Docker Desktop (et, au choix, sa machine Linux et ses réglages), puis le réinstalle.
    Réservé à l'interface : jamais déclenché par l'IA."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    if docker_doctor.job.get("status") == "running":
        return {"result": "Une opération Docker est déjà en cours."}
    p = payload or {}
    asyncio.create_task(docker_doctor.reinstall(remove_data=bool(p.get("remove_data", True)),
                                                reinstall=p.get("mode", "reinstall") != "uninstall"))
    return {"result": "Désinstallation lancée." if p.get("mode") == "uninstall" else "Réinstallation de Docker lancée."}


@app.post("/vm/stop")
async def vm_stop():
    await vm_browser.close()
    return {"result": await asyncio.to_thread(vm_control.stop)}


@app.post("/vm/reset")
async def vm_reset(payload: dict | None = None):
    await vm_browser.close()
    return {"result": await asyncio.to_thread(vm_control.reset, bool((payload or {}).get("wipe_home", False)))}


@app.get("/vm/info")
async def vm_info():
    if not await asyncio.to_thread(vm_control.is_running):
        return {"result": "La VM est éteinte."}
    return {"result": await asyncio.to_thread(vm_control.info)}


VM_APPS = {
    "terminal": "xterm -fa Monospace -fs 11 -bg '#15161b' -fg '#ebe8e2' -e bash -c 'cd /root/vm_shared; exec bash'",
    "files": "pcmanfm /root/vm_shared",
    "firefox": "firefox-esr",
    "chromium": "chromium --no-sandbox --user-data-dir=/root/.chromium-agent --remote-debugging-port=9222 --no-first-run",
}


@app.post("/vm/open")
async def vm_open(payload: dict):
    app_name = payload.get("app", "")
    if app_name == "vscode":
        return {"result": await asyncio.to_thread(vm_control.open_code, payload.get("path", ""))}
    if app_name not in VM_APPS:
        return {"result": "Application inconnue."}
    if not await asyncio.to_thread(vm_control.is_running):
        return {"result": "Démarre d'abord la VM."}
    return {"result": await asyncio.to_thread(vm_control.open_app, VM_APPS[app_name])}


@app.post("/vm/web")
async def vm_web(payload: dict):
    """Ouvre une adresse dans le navigateur de la VM (barre d'adresse du panneau Bureau)."""
    url = str((payload or {}).get("url", "")).strip()
    if not url:
        return {"error": "Donne une adresse."}
    if not await asyncio.to_thread(vm_control.is_running):
        r = await vm_start()
        if r.get("error") or r.get("building"):
            return r
    try:
        out = await vm_browser.open(url)
    except Exception as e:
        return {"error": f"Navigateur de la VM : {e}"}
    return {"result": out.split("\n")[0][:200] or "Page ouverte."}


# ---------- Passage de main (CAPTCHA, codes, paiement...) ----------

@app.get("/user-actions")
def user_actions_list():
    return user_actions.list_pending()


@app.post("/user-actions/{action_id}")
async def user_action_answer(action_id: str, request: Request, payload: dict | None = None):
    if not _ui_only(request):
        return _deny()
    payload = payload or {}
    ok = user_actions.resolve(action_id, str(payload.get("text", "")), bool(payload.get("cancelled", False)))
    return {"ok": ok, "result": "Merci, l'IA reprend." if ok else "Cette demande n'est plus en attente."}


# ---------- Coffre des comptes ----------

@app.get("/user/profile")
def user_profile_get():
    return user_profile.get()


@app.post("/user/profile")
def user_profile_set(payload: dict):
    return user_profile.update(**(payload or {}))


@app.get("/browser/profiles")
async def browser_profiles_list():
    d = browser_profiles.data()
    d["running"] = vm_browser.profile_id
    g = await vm_browser.google_status()
    if g is not None and vm_browser.profile_id:
        d["google_connected"] = {vm_browser.profile_id: g}
    return d


@app.post("/browser/profiles")
def browser_profiles_save(payload: dict):
    p = payload or {}
    if "auto" in p and len(p) == 1:
        browser_profiles.set_auto(bool(p["auto"]))
        return {"ok": True, "result": "Choix automatique " + ("activé." if p["auto"] else "désactivé.")}
    return browser_profiles.upsert(str(p.get("id", "")), name=p.get("name"), emoji=p.get("emoji"), color=p.get("color"),
                                   notes=p.get("notes"), google=p.get("google"), accounts=p.get("accounts"), sites=p.get("sites"))


@app.delete("/browser/profiles/{pid}")
def browser_profiles_delete(pid: str):
    return browser_profiles.delete(pid)


@app.post("/browser/profiles/{pid}/open")
async def browser_profiles_open(pid: str, payload: dict | None = None):
    """Ouvre ce profil dans le navigateur de la VM (et une page : la connexion Google par défaut)."""
    url = str((payload or {}).get("url") or "")
    try:
        msg = await vm_browser.switch_profile(pid)
        if url:
            await vm_browser.open(url, profile=pid)
        return {"ok": True, "result": (msg or "Profil déjà ouvert.") + (" Termine la connexion dans l'onglet Machine virtuelle : elle restera enregistrée dans ce profil." if "google" in url else "")}
    except Exception as e:
        return {"ok": False, "result": f"Impossible d'ouvrir le profil : {e}"}


@app.get("/accounts")
def accounts_list():
    return account_vault.public_list()


@app.post("/accounts")
def accounts_save(payload: dict):
    p = payload or {}
    result = account_vault.save(
        service=p.get("service", ""), label=p.get("label", ""), username=p.get("username", ""), email=p.get("email", ""),
        url=p.get("url", ""), notes=p.get("notes", ""), password=p.get("password") or None, generate=bool(p.get("generate")),
        author="toi", account_id=p.get("id", ""), tags=p.get("tags"), domains=p.get("domains"),
        totp_secret=p.get("totp") or None, custom=p.get("custom"), ai_allowed=p.get("ai_allowed"), status=p.get("status", ""))
    return {"result": result, "ok": "enregistré" in result}


def _ui_only(request: Request) -> bool:
    """Vrai seulement pour la page de l'interface (en-tête ajouté par elle, requête de même origine)."""
    h = {k.lower(): v for k, v in dict(request.headers).items()}
    return h.get("x-agent-ui") == "1" and h.get("sec-fetch-site", "same-origin") in ("same-origin", "none")


@app.post("/web/stop")
async def web_stop(request: Request):
    """Bouton « Arrêter » de la vue en direct : le pilote du navigateur s'arrête à l'étape suivante."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    agent._web_stop = True
    return {"ok": True}


@app.post("/accounts/capture/start")
async def accounts_capture_start(request: Request, payload: dict):
    """Ajout de compte par détection : ouvre le navigateur de l'IA, tu te connectes, la fiche se remplit toute seule."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    try:
        return await account_capture.start(str((payload or {}).get("url") or ""))
    except ModuleNotFoundError:
        return _need_browser()
    except Exception as e:
        if "No module named" in str(e):
            return _need_browser()
        return JSONResponse({"error": f"Navigateur de l'IA indisponible : {e}"}, 503)


def _need_browser():
    """Le navigateur de l'IA (Playwright + Chromium) manque : on lance son installation tout de suite (uv, ~1 min)."""
    try:
        if not py_components.job.get("running"):
            py_components.install(["navigateur"])
    except Exception:
        pass
    return JSONResponse({"error": "Le navigateur de l'IA n'était pas installé : son installation vient de démarrer (environ une minute, "
                                  "Chromium continue en arrière-plan). Réessaie juste après.", "installing": "navigateur"}, 424)


@app.get("/accounts/capture/status")
async def accounts_capture_status(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return account_capture.status()


@app.post("/accounts/capture/stop")
async def accounts_capture_stop(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return account_capture.stop()


@app.get("/accounts/audit")
async def accounts_audit():
    return await asyncio.to_thread(account_vault.audit)


@app.post("/accounts/import")
async def accounts_import(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    text = str((payload or {}).get("csv", ""))
    if not text.strip():
        return {"result": "Fichier vide.", "added": 0}
    return await asyncio.to_thread(account_vault.import_csv, text[:5_000_000])


@app.post("/accounts/{account_id}/rotate")
def accounts_rotate(account_id: str, payload: dict):
    return {"result": account_vault.rotate(account_id, str((payload or {}).get("step", "start")))}


@app.post("/accounts/reveal")
def accounts_reveal(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    if vault_lock.is_locked():
        return JSONResponse({"error": "Coffre verrouillé : tape ton code.", "locked": True}, 423)
    p = payload or {}
    value = account_vault.reveal(p.get("id") or p.get("service", ""), p.get("field", "password"))
    return {"value": value, "password": value}


@app.get("/accounts/{account_id}/totp")
def accounts_totp(account_id: str):
    if vault_lock.is_locked():
        return JSONResponse({"error": "Coffre verrouillé.", "locked": True}, 423)
    return account_vault.totp_now(account_id)


@app.post("/accounts/{account_id}/ai")
def accounts_ai(account_id: str, payload: dict):
    return {"result": account_vault.set_ai_allowed(account_id, bool((payload or {}).get("allowed", True)))}


@app.post("/accounts/generate")
def accounts_generate(payload: dict | None = None):
    from tools.accounts import generate_password
    return {"password": generate_password(int((payload or {}).get("length", 20)))}


@app.delete("/accounts/{account_id}")
def accounts_delete(account_id: str):
    return {"result": account_vault.remove(account_id)}


# ---------- Règles de l'IA (modifiables par elle et par toi) ----------

@app.get("/rules")
def rules_get():
    return {"rules": rule_store.load(), "journal": rule_store.journal(80),
            "allowed": bool(CONFIG.get("autonomy", {}).get("allow_self_rules", True))}


@app.post("/rules")
def rules_add(payload: dict):
    result = rule_store.add((payload or {}).get("text", ""), "toi")
    return {"result": result, "ok": result.startswith("Règle ajoutée")}


@app.post("/rules/{rule_id}")
def rules_update(rule_id: str, payload: dict):
    payload = payload or {}
    if "enabled" in payload and "text" not in payload:
        return {"result": rule_store.set_enabled(rule_id, bool(payload["enabled"]))}
    result = rule_store.update(rule_id, payload.get("text", ""), "toi")
    return {"result": result, "ok": result.endswith("modifiée.")}


@app.delete("/rules/{rule_id}")
def rules_delete(rule_id: str):
    return {"result": rule_store.remove(rule_id, "toi")}


@app.post("/rules/journal/{entry_id}/undo")
def rules_undo(entry_id: str):
    entry = next((e for e in rule_store.journal(500) if e["id"] == entry_id), None)
    if entry and entry.get("kind") == "setting":
        r = apply_settings({entry["key"]: entry["old"]}, "toi", "annulation")
        return {"result": "Réglage remis à sa valeur précédente." if not r["errors"] else r["errors"][0]}
    return {"result": rule_store.undo(entry_id)}


# ---------- Email ----------

@app.get("/email/status")
def email_status():
    return email_tools.status()


@app.post("/email/config")
async def email_config(payload: dict, request: Request):
    """Réglage de la boîte depuis l'interface (le mot de passe d'application ne passe jamais par l'IA)."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    p = payload or {}
    if p.get("forget"):
        return {"ok": True, "result": email_tools.forget()}
    return await asyncio.to_thread(email_tools.configure, p.get("address", ""), p.get("app_password", ""), p.get("provider", ""),
                                   p.get("imap_host", ""), int(p.get("imap_port") or 993), p.get("smtp_host", ""),
                                   int(p.get("smtp_port") or 587), p.get("signature", ""))


@app.get("/email/inbox")
async def email_inbox(folder: str = "INBOX", limit: int = 20, unread: bool = False, q: str = ""):
    try:
        return {"items": await asyncio.to_thread(email_tools.list_emails_data, folder, limit, unread, q)}
    except Exception as e:
        return {"items": [], "error": str(e)[:300]}


@app.get("/email/message/{uid}")
async def email_message(uid: str, folder: str = "INBOX"):
    return {"text": await asyncio.to_thread(email_tools.read_email, uid, folder, False)}


# ---------- Routines (tâches récurrentes) ----------

@app.get("/routines")
def list_routines():
    return routine_scheduler.list_routines()


@app.post("/routines")
async def add_routine(payload: dict):
    goal = payload.get("goal", "").strip()
    if not goal:
        return {"error": "goal manquant"}
    return {"result": routine_scheduler.add_routine(goal, int(payload.get("every_minutes", 60) or 60), payload.get("name", ""),
                                                    payload.get("at") or None, payload.get("days") or None)}


@app.post("/routines/parse")
async def parse_routine(payload: dict):
    """« chaque matin à 8 h résume mes mails » → horaire + consigne, à confirmer avant de créer."""
    from routines import parse_schedule
    return parse_schedule(str((payload or {}).get("text", ""))[:500])


@app.post("/routines/{routine_id}/toggle")
async def toggle_routine(routine_id: str, payload: dict):
    return {"result": routine_scheduler.toggle_routine(routine_id, bool(payload.get("enabled", True)))}


@app.post("/routines/{routine_id}/run")
async def run_routine(routine_id: str):
    return {"result": routine_scheduler.run_now(routine_id)}


@app.delete("/routines/{routine_id}")
async def delete_routine(routine_id: str):
    return {"result": routine_scheduler.remove_routine(routine_id)}


# ---------- Modèles Ollama ----------

pull_progress: dict[str, str] = {}


@app.get("/models")
async def list_models():
    try:
        installed = await llm.list_models()
    except Exception as e:
        return {"error": f"Ollama injoignable : {e}", "installed": [], "roles": llm.models, "pulls": pull_progress}
    return {"installed": installed, "roles": llm.models, "pulls": pull_progress}


pull_detail: dict[str, dict] = {}  # octets reçus, taille, débit, temps restant (onglet Modèles)


async def start_pull(name: str) -> bool:
    """Lance un téléchargement en arrière-plan (sauf s'il tourne déjà). Renvoie False si déjà en cours."""
    if pull_detail.get(name, {}).get("status") in ("demarrage", "telechargement", "verification", "fin"):
        return False

    async def progress(text):
        pull_progress[name] = text

    async def detail(d):
        pull_detail[name] = {**pull_detail.get(name, {}), **d, "at": time.time()}

    async def run():
        pull_progress[name] = "démarrage..."
        pull_detail[name] = {"status": "demarrage", "done": 0, "total": 0, "speed": 0, "at": time.time()}
        try:
            result = await llm.pull_model(name, on_progress=progress, on_detail=detail)
        except Exception as e:
            result = f"Erreur : {e}"
            pull_detail[name] = {"status": "error", "error": str(e), "at": time.time()}
        pull_progress[name] = result

    asyncio.create_task(run())
    return True


@app.post("/models/pull")
async def pull_model(payload: dict):
    name = payload.get("name", "").strip()
    if not name:
        return {"error": "name manquant"}
    if not await start_pull(name):
        return {"result": f"{name} est déjà en cours de téléchargement."}
    return {"result": f"Téléchargement de {name} lancé."}


@app.post("/models/assign")
def assign_model(payload: dict):
    return {"result": llm.set_role_model(payload.get("role", "general"), payload.get("model_name", ""))}


# ---------- Explorateur du workspace ----------

WORKSPACE = (DATA / CONFIG["workspace_dir"]).resolve()


def _ws_path(rel: str) -> Path:
    target = (WORKSPACE / rel).resolve()
    if target != WORKSPACE and WORKSPACE not in target.parents:
        raise PermissionError("Chemin hors du workspace.")
    return target


@app.get("/workspace/list")
def workspace_list(path: str = ""):
    try:
        folder = _ws_path(path)
    except PermissionError as e:
        return {"error": str(e)}
    if not folder.is_dir():
        return {"error": "Dossier introuvable."}
    entries = []
    for p in sorted(folder.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower())):
        if p.name.startswith("."):
            continue
        entries.append({
            "name": p.name,
            "path": str(p.relative_to(WORKSPACE)).replace("\\", "/"),
            "dir": p.is_dir(),
            "size": p.stat().st_size if p.is_file() else None,
            "modified": p.stat().st_mtime,
        })
    return {"path": path, "entries": entries}


@app.get("/workspace/file")
def workspace_file(path: str, download: bool = False):
    try:
        target = _ws_path(path)
    except PermissionError as e:
        return {"error": str(e)}
    if not target.is_file():
        return {"error": "Fichier introuvable."}
    if download:
        return FileResponse(str(target), filename=target.name)
    if target.stat().st_size > 400_000:
        return {"path": path, "content": None, "too_large": True}
    return {"path": path, "content": target.read_text(encoding="utf-8", errors="replace")}


@app.get("/workspace/raw")
def workspace_raw(path: str):
    """Sert un fichier du workspace tel quel (images, vidéos, PDF...) pour l'afficher dans le chat."""
    try:
        target = _ws_path(path)
    except PermissionError as e:
        return JSONResponse({"error": str(e)}, 403)
    if not target.is_file():
        return JSONResponse({"error": "Fichier introuvable."}, 404)
    return FileResponse(str(target))


@app.post("/workspace/file")
def workspace_save(payload: dict):
    path = payload.get("path", "").strip()
    if not path:
        return {"error": "Chemin manquant."}
    try:
        _ws_path(path)
    except PermissionError as e:
        return {"error": str(e)}
    editor_files.write_file(path, payload.get("content", ""))
    return {"result": f"Enregistré : {path}"}


# ---------- Pièces jointes du chat ----------

MAX_UPLOAD_BYTES = 25 * 1024 * 1024
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}


@app.post("/upload")
def upload(payload: dict):
    """Reçoit un fichier en base64 (pas de dépendance multipart) et le range dans workspace/uploads."""
    import base64
    import re as _re
    # Pas d'espaces : un chemin sans ambiguïté, que le modèle recopie sans le couper
    name = _re.sub(r"[^\w.\-]", "_", Path(payload.get("name") or "fichier").name.strip()) or "fichier"
    try:
        data = base64.b64decode(payload.get("data_b64", ""), validate=True)
    except Exception:
        return {"error": "Fichier illisible."}
    if len(data) > MAX_UPLOAD_BYTES:
        return {"error": "Fichier trop gros (25 Mo maximum)."}
    folder = _ws_path("uploads")
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / name
    stem, suffix, n = target.stem, target.suffix, 1
    while target.exists():
        target = folder / f"{stem}_{n}{suffix}"
        n += 1
    target.write_bytes(data)
    rel = f"uploads/{target.name}"
    kind = "image" if suffix.lower() in IMAGE_EXT else "fichier"
    return {"path": rel, "kind": kind, "size": len(data)}


# ---------- Historique des modifications (diff + annulation) ----------

@app.get("/history")
def history_list(limit: int = 100, path: str | None = None):
    return change_history.list_changes(limit, path)


@app.get("/history/{change_id}/diff", response_class=PlainTextResponse)
def history_diff(change_id: str):
    return change_history.diff(change_id)


@app.post("/history/{change_id}/undo")
async def history_undo(change_id: str, payload: dict | None = None):
    force = bool((payload or {}).get("force", False))
    return {"result": await asyncio.to_thread(change_history.undo, change_id, force)}


# ---------- Extensions : connecteurs API ----------

@app.get("/extensions/connectors")
def ext_connectors():
    return {"items": agent.connectors.public_list(), "templates": CONNECTOR_TEMPLATES, "auth_types": AUTH_TYPES}


@app.post("/extensions/connectors")
def ext_connector_save(payload: dict):
    result = agent.connectors.upsert(payload or {})
    return {"result": result, "ok": result.endswith("enregistré.")}


@app.delete("/extensions/connectors/{name}")
def ext_connector_delete(name: str):
    return {"result": agent.connectors.remove(name)}


@app.post("/extensions/connectors/{name}/toggle")
def ext_connector_toggle(name: str, payload: dict):
    return {"result": agent.connectors.set_enabled(name, bool(payload.get("enabled", True)))}


@app.post("/extensions/connectors/{name}/test")
async def ext_connector_test(name: str, payload: dict | None = None):
    payload = payload or {}
    body = payload.get("body")
    if isinstance(body, str):
        body = body.strip() or None
        if body:
            try:
                body = json.loads(body)
            except json.JSONDecodeError:
                pass  # envoyé tel quel (texte brut)
    result = await asyncio.to_thread(agent.connectors.call, name, payload.get("method", "GET"),
                                     payload.get("path", ""), None, body)
    return {"result": result[:6000], "ok": result.startswith("HTTP 2")}


# ---------- Extensions : serveurs MCP ----------

@app.get("/extensions/mcp")
def ext_mcp():
    return {"items": agent.mcp.status(), "templates": MCP_TEMPLATES}


@app.post("/extensions/mcp")
async def ext_mcp_save(payload: dict):
    result = await asyncio.to_thread(agent.mcp.upsert, payload or {})
    return {"result": result, "ok": result.endswith("enregistré.")}


@app.delete("/extensions/mcp/{name}")
async def ext_mcp_delete(name: str):
    return {"result": await asyncio.to_thread(agent.mcp.remove, name)}


@app.post("/extensions/mcp/{name}/toggle")
async def ext_mcp_toggle(name: str, payload: dict):
    return {"result": await asyncio.to_thread(agent.mcp.set_enabled, name, bool(payload.get("enabled", True)))}


@app.post("/extensions/mcp/import")
async def ext_mcp_import(payload: dict):
    return {"result": await asyncio.to_thread(agent.mcp.import_config, payload or {})}


@app.post("/extensions/mcp/{name}/test")
async def ext_mcp_test(name: str):
    return await asyncio.to_thread(agent.mcp.test, name)


# ---------- Extensions : skills ----------

@app.get("/extensions/skills")
def ext_skills():
    return agent.skills.list()


@app.post("/extensions/skills/install-builtins")
def ext_skills_install_builtins():
    n = _install_builtin_skills()
    return {"ok": True, "result": f"{n} skill(s) installé(s)." if n else "Tous les skills intégrés sont déjà installés.",
            "installed": n}


@app.get("/extensions/skills/{name}")
def ext_skill_get(name: str):
    return agent.skills.get(name) or {"error": "Skill introuvable."}


@app.post("/extensions/skills")
def ext_skill_save(payload: dict):
    result = agent.skills.save(payload.get("name", ""), payload.get("description", ""),
                               payload.get("body", ""), bool(payload.get("enabled", True)))
    return {"result": result, "ok": result.endswith("enregistré.")}


@app.delete("/extensions/skills/{name}")
def ext_skill_delete(name: str):
    return {"result": agent.skills.remove(name)}


@app.post("/extensions/skills/{name}/toggle")
def ext_skill_toggle(name: str, payload: dict):
    return {"result": agent.skills.set_enabled(name, bool(payload.get("enabled", True)))}


# ---------- Extensions : plugins (gestion) ----------

@app.post("/plugins/{name}/toggle")
def plugin_toggle(name: str, payload: dict):
    return {"result": plugins.set_enabled(name, bool(payload.get("enabled", True)))}


@app.delete("/plugins/{name}")
def plugin_delete(name: str):
    return {"result": plugins.remove(name)}


# ---------- Créer un outil à partir de N'IMPORTE QUEL dépôt GitHub ----------

GH_TOOL_PROMPT = """Tu transformes un projet GitHub en OUTIL pour un assistant IA. L'outil est une fonction Python
run(...) exécutée dans une sandbox Linux (Python 3.12, internet, pip disponible ; pas d'écran).

Dépôt : {full} — {desc}
Langage principal : {lang}
Fichiers : {files}

README (extrait) :
{readme}

{extra}

Écris l'outil le plus UTILE qu'on peut tirer de ce projet pour un assistant (une action claire, des paramètres simples).
Règles :
- Si c'est une bibliothèque Python publiée : installe-la au premier appel (subprocess pip install --quiet <paquet>, ou
  pip install git+https://github.com/{full}) puis importe-la DANS run.
- Si c'est un outil en ligne de commande : installe-le puis appelle-le avec subprocess (timeout), renvoie sa sortie.
- Si c'est une API web documentée : appelle-la avec requests.
- run renvoie un texte lisible ou un dict JSON ; gère les erreurs (message clair, jamais d'exception brute).
- Paramètres avec des valeurs par défaut sensées. Pas de input(), pas de boucle infinie, pas de fichiers hors /tmp.
Réponds EXACTEMENT sous cette forme (d'abord un petit JSON SANS le code, puis le code dans un bloc python) :
```json
{{"name": "nom_court_snake_case", "description": "ce que fait l'outil et QUAND l'utiliser (une ou deux phrases)",
 "parameters": "param: type = défaut, …", "example": {{"param": "valeur de test"}}}}
```
```python
# le code Python complet de run.py, avec def run(...) au niveau du module
```"""


def _gh_parse_proposal(out: str) -> dict | None:
    """Lit la proposition du modèle, quelle que soit sa forme : JSON + bloc python (demandé), ou JSON avec le code
    dedans (ancien format, souvent cassé par les guillemets et retours à la ligne du code)."""
    out = re.sub(r"<think>[\s\S]*?</think>", "", out or "")
    code_m = re.search(r"```(?:python|py)\s*\n([\s\S]*?)```", out)
    json_m = re.search(r"```json\s*\n([\s\S]*?)```", out) or re.search(r"\{[\s\S]*?\}\s*(?=```|$)", out) or re.search(r"\{[\s\S]*\}", out)
    prop = None
    if json_m:
        raw = json_m.group(1) if json_m.re.pattern.startswith("```") else json_m.group(0)
        for cand in (raw, re.sub(r",\s*([}\]])", r"\1", raw)):
            try:
                prop = json.loads(cand, strict=False); break
            except Exception:
                continue
    if prop is None:   # au pire, on récupère les champs un par un
        prop = {}
        for k in ("name", "description", "parameters"):
            m = re.search(rf'"{k}"\s*:\s*"((?:[^"\\]|\\.)*)"', out)
            if m:
                prop[k] = m.group(1).encode().decode("unicode_escape", errors="ignore")
    if code_m:
        prop["code"] = code_m.group(1).strip() + "\n"
    return prop if prop.get("code") else None


def _gh_fix_entry(code: str) -> str:
    """Le modèle a appelé sa fonction main() ou fetch() au lieu de run() : on ajoute run() qui l'appelle."""
    import ast
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return code
    funcs = [n.name for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))]
    if "run" in funcs or not funcs:
        return code
    pick = next((f for f in ("main", "execute", "tool", "handler") if f in funcs), funcs[-1])
    return code.rstrip() + f"\n\n\ndef run(**kwargs):\n    return {pick}(**kwargs)\n"


def _gh_parse(url: str):
    m = re.match(r"(?:https?://)?(?:www\.)?github\.com/([^/\s]+)/([^/\s#?]+)(?:/(tree|blob)/([^/]+)/?(\S*))?", url.strip())
    if not m:
        return None
    return {"owner": m.group(1), "repo": m.group(2).removesuffix(".git"), "kind": m.group(3), "ref": m.group(4), "path": (m.group(5) or "").strip("/")}


@app.post("/plugins/github/analyze")
async def plugins_github_analyze(payload: dict):
    """Lit un dépôt GitHub (métadonnées, README, fichiers) et propose un outil prêt à tester : soit le plugin du dépôt
    (manifest.json), soit un outil écrit par l'IA qui enveloppe le projet. Rien n'est exécuté ni enregistré ici."""
    g = _gh_parse(str((payload or {}).get("url", "")))
    if not g:
        return {"error": "Colle l'adresse d'un dépôt GitHub (https://github.com/utilisateur/projet)."}
    full = f"{g['owner']}/{g['repo']}"
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "NoctysAI"}
    try:
        async with httpx.AsyncClient(timeout=20, headers=headers, follow_redirects=True) as c:
            meta = (await c.get(f"https://api.github.com/repos/{full}")).json()
            if meta.get("message") == "Not Found":
                return {"error": "Dépôt introuvable (ou privé)."}
            ref = g["ref"] or meta.get("default_branch") or "main"
            tree = (await c.get(f"https://api.github.com/repos/{full}/git/trees/{ref}?recursive=1")).json().get("tree", [])
            files = [t["path"] for t in tree if t.get("type") == "blob"]
            sub = g["path"] + "/" if g["path"] and g["kind"] == "tree" else ""
            scoped = [f for f in files if f.startswith(sub)] if sub else files
            readme_path = next((f for f in scoped if re.fullmatch(re.escape(sub) + r"readme(\.\w+)?", f, re.I)), None) or \
                next((f for f in files if re.fullmatch(r"readme(\.\w+)?", f, re.I)), None)
            raw = lambda path: c.get(f"https://raw.githubusercontent.com/{full}/{ref}/{path}")  # noqa: E731
            readme = (await raw(readme_path)).text[:9000] if readme_path else ""
            manifest = None
            if (sub + "manifest.json") in files:
                try:
                    manifest = (await raw(sub + "manifest.json")).json()
                except Exception:
                    manifest = None
            extra = ""
            if g["kind"] == "blob" and g["path"]:
                extra = f"Fichier visé ({g['path']}) :\n" + (await raw(g["path"])).text[:6000]
            else:
                for cand in ("setup.py", "pyproject.toml", "package.json"):
                    if (sub + cand) in files:
                        extra += f"\n{cand} :\n" + (await raw(sub + cand)).text[:2500]
                        break
    except Exception as e:
        return {"error": f"GitHub ne répond pas ({type(e).__name__}). Vérifie ta connexion."}
    info = {"full": full, "description": meta.get("description") or "", "stars": meta.get("stargazers_count", 0),
            "language": meta.get("language") or "", "license": (meta.get("license") or {}).get("spdx_id") or "",
            "updated": (meta.get("pushed_at") or "")[:10], "url": meta.get("html_url"), "files": len(files)}
    if manifest and manifest.get("name"):
        try:
            code = (await httpx.AsyncClient(timeout=20, headers=headers).get(
                f"https://raw.githubusercontent.com/{full}/{ref}/{sub}{manifest.get('entry', 'run.py')}")).text
        except Exception:
            code = ""
        fn = manifest.get("function", "run")
        return {"repo": info, "mode": "plugin", "check": plugins.check_source(code, fn) if code else "code du plugin introuvable",
                "proposal": {"name": re.sub(r"[^a-z0-9_]", "_", manifest["name"].lower())[:40], "function": fn,
                "description": manifest.get("description", ""), "parameters": manifest.get("parameters", ""), "code": code, "example": {}}}
    prompt = GH_TOOL_PROMPT.format(full=full, desc=info["description"], lang=info["language"],
                                   files=", ".join(scoped[:60]), readme=readme or "(pas de README)", extra=extra[:7000])
    try:
        out = await llm.chat([{"role": "user", "content": prompt}], think=False)
    except Exception as e:
        return {"repo": info, "error": f"Le modèle n'a pas pu écrire l'outil : {e}"}
    prop = _gh_parse_proposal(out)
    if not prop:
        return {"repo": info, "error": "Le modèle n'a pas rendu un outil lisible. Réessaie (ou choisis un modèle plus fort pour le code)."}
    prop["name"] = re.sub(r"[^a-z0-9_]", "_", str(prop.get("name") or g["repo"]).lower())[:40].strip("_") or "outil_github"
    prop["code"] = _gh_fix_entry(f"# Outil créé à partir de https://github.com/{full}\n" + str(prop["code"]))
    err = plugins.check_source(prop["code"], "run")
    if err:   # une seconde chance : le modèle corrige son propre code
        try:
            fix = await llm.chat([{"role": "user", "content": prompt}, {"role": "assistant", "content": out},
                                  {"role": "user", "content": f"Ce code ne passe pas la vérification : {err}. Renvoie le même format, "
                                                              "avec un code Python corrigé qui définit run(...) au niveau du module."}], think=False)
            p2 = _gh_parse_proposal(fix)
            if p2:
                c2 = _gh_fix_entry(f"# Outil créé à partir de https://github.com/{full}\n" + str(p2["code"]))
                if not plugins.check_source(c2, "run"):
                    prop["code"], err = c2, None
        except Exception:
            pass
    if not isinstance(prop.get("example"), dict):
        prop["example"] = {}
    return {"repo": info, "mode": "generated", "proposal": prop, "check": err}


@app.get("/plugins/github/search")
async def plugins_github_search(q: str):
    """Recherche de projets GitHub utiles comme outils (les plus étoilés d'abord)."""
    q = q.strip()
    if len(q) < 2:
        return {"items": []}
    try:
        async with httpx.AsyncClient(timeout=15, headers={"Accept": "application/vnd.github+json", "User-Agent": "NoctysAI"}) as c:
            d = (await c.get("https://api.github.com/search/repositories", params={"q": q, "sort": "stars", "per_page": 12})).json()
    except Exception as e:
        return {"items": [], "error": f"GitHub ne répond pas ({type(e).__name__})."}
    return {"items": [{"full": r["full_name"], "description": (r.get("description") or "")[:200], "stars": r.get("stargazers_count", 0),
                       "language": r.get("language") or "", "url": r["html_url"], "updated": (r.get("pushed_at") or "")[:10]}
                      for r in d.get("items", [])]}


@app.post("/plugins/save")
def plugin_save(payload: dict):
    """Créer ou modifier un plugin depuis l'éditeur de l'onglet Extensions."""
    name = str(payload.get("name", "")).strip()
    code = str(payload.get("code", ""))
    description = str(payload.get("description", "")).strip()
    parameters = str(payload.get("parameters", "")).strip()
    safe = tool_creator._safe_name(name)
    if not safe:
        return {"result": "Donne un nom à l'outil (lettres, chiffres, _).", "ok": False}
    exists = (plugins.plugins_dir / safe / "manifest.json").exists()
    if payload.get("new") and not exists:
        result = tool_creator.create_tool(safe, description, code, str(payload.get("function") or "run"), parameters)
        ok = (plugins.plugins_dir / safe / "manifest.json").exists()   # (« Outil non créé » contient aussi « créé »)
    elif payload.get("new") and exists and not payload.get("replace"):
        return {"result": f"Un outil « {safe} » existe déjà.", "ok": False, "exists": True, "name": safe}
    else:
        result = tool_creator.update_tool(safe, code, description or None, parameters)
        ok = "mis à jour" in result and "refusée" not in result
    if ok:
        plugins.discover()
    return {"result": result.split(" Teste-le")[0], "ok": ok, "name": safe}


@app.get("/plugins/{name}/code", response_class=PlainTextResponse)
def plugin_code(name: str):
    return plugins.read_code(name)


@app.post("/plugins/{name}/test")
async def plugin_test(name: str, payload: dict | None = None):
    return {"result": await asyncio.to_thread(tool_creator.test_tool, name, (payload or {}).get("arguments") or {})}


# ---------- Logos (modèles, intégrations, extensions), mis en cache sur le disque ----------

@app.get("/logo")
async def logo(c: str = ""):
    # Jamais d'attente réseau ici : sinon des dizaines de logos bloquaient toutes les autres requêtes
    state, data, mime = await asyncio.to_thread(logos.lookup, c[:400])
    if state != "hit":
        # « pending » : la page réessaiera dans quelques secondes (le téléchargement tourne en fond)
        return Response(status_code=404, headers={
            "Cache-Control": "no-store" if state == "pending" else "max-age=3600",
            "X-Logo": state})
    # Une image SVG ouverte seule ne doit jamais pouvoir exécuter de script
    return Response(data, media_type=mime, headers={
        "Cache-Control": "public, max-age=2592000", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox"})


# ---------- Marketplace : MCP, skills, plugins ----------

@app.get("/market/search")
async def market_search(q: str = "", kind: str = "all"):
    return await asyncio.to_thread(marketplace.search, q, kind)


@app.get("/market/item")
async def market_item(id: str):
    return await asyncio.to_thread(marketplace.details, id)


@app.post("/market/install")
async def market_install(payload: dict):
    r = await asyncio.to_thread(marketplace.install, str(payload.get("id", "")), payload.get("env") or {})
    if r.get("ok"):
        plugins.discover()
    return r


@app.post("/market/from-link")
async def market_from_link(payload: dict):
    """Ajout d'une extension depuis un lien (GitHub, npm, PyPI) : on regarde le dépôt et on propose ce qui s'installe."""
    url = str((payload or {}).get("url", ""))[:500]
    try:
        return await asyncio.to_thread(marketplace.from_link, url)
    except Exception as e:
        return {"error": f"Analyse impossible : {str(e)[:200]}"}


@app.get("/market/logos")
def market_logos():
    """Logos connus par nom (skills, plugins, intégrations) pour les listes de l'onglet Extensions."""
    out = {p["name"]: p["logo"] for p in PLUGIN_CATALOG if p.get("logo")}
    out.update({k["name"]: k["logo"] for k in BUILTIN_SKILLS if k.get("logo")})
    out.update({i["id"]: i["logo"] for i in INTEGRATIONS if i.get("logo")})
    out.update({c["name"]: c["logo"] for c in agent.mcp.load() if c.get("logo")})
    return out


@app.get("/market/models")
async def market_models(q: str = "", uncensored: bool = False, sort: str = "telechargements", cat: str = "", author: str = "", limit: int = 30):
    try:
        return {"items": await asyncio.to_thread(marketplace.search_models, q, bool(uncensored) and str(uncensored).lower() != "false",
                                                 limit, sort, cat, author)}
    except Exception:
        return {"items": [], "error": "Hugging Face ne répond pas. Vérifie ta connexion Internet, puis réessaie."}


@app.get("/market/model-files")
async def market_model_files(repo: str):
    try:
        return await asyncio.to_thread(marketplace.model_files, repo)
    except Exception:
        return {"error": "Hugging Face ne répond pas. Vérifie ta connexion Internet, puis réessaie."}


@app.post("/market/uninstall")
async def market_uninstall(payload: dict):
    return await asyncio.to_thread(marketplace.uninstall, str(payload.get("id", "")))


# ---------- API compatible OpenAI (pour tes autres applications) ----------
# Base : http://localhost:8787/v1 — modèle « agent-ia » = ton IA complète, avec tous ses outils.

def _api_denied(request: Request):
    cfg = CONFIG.get("api", {})
    if not cfg.get("enabled", True):
        return JSONResponse({"error": {"message": "API désactivée (onglet Extensions → API locale).", "type": "forbidden"}}, 403)
    key = (cfg.get("key") or "").strip()
    if key and request.headers.get("authorization", "") != f"Bearer {key}":
        return JSONResponse({"error": {"message": "Clé d'API invalide.", "type": "invalid_api_key"}}, 401)
    return None


@app.get("/v1/models")
def openai_models(request: Request):
    denied = _api_denied(request)
    if denied:
        return denied
    return {"object": "list", "data": [{"id": m, "object": "model", "created": 0, "owned_by": "local"}
                                       for m in ("agent-ia", "agent-ia-rapide", "agent-ia-ultra")]}


@app.post("/v1/chat/completions")
async def openai_chat(request: Request):
    denied = _api_denied(request)
    if denied:
        return denied
    body = await request.json()
    msgs = [m for m in body.get("messages", []) if isinstance(m, dict)]

    def text_of(m):
        c = m.get("content", "")
        if isinstance(c, list):  # format « parts » d'OpenAI
            return "\n".join(p.get("text", "") for p in c if isinstance(p, dict))
        return str(c or "")

    last_user = next((i for i in range(len(msgs) - 1, -1, -1) if msgs[i].get("role") == "user"), None)
    if last_user is None:
        return JSONResponse({"error": {"message": "Aucun message utilisateur.", "type": "invalid_request_error"}}, 400)
    question = text_of(msgs[last_user])
    history = [{"role": m.get("role") if m.get("role") in ("user", "assistant", "system") else "user",
                "content": text_of(m)} for m in msgs[:last_user]]
    created = int(time.time())
    cid = f"chatcmpl-{created}{os.getpid()}"
    model_name = str(body.get("model") or "agent-ia")
    api_mode = model_name.rsplit("-", 1)[-1] if model_name.endswith(("-rapide", "-ultra", "-auto")) else None

    if not body.get("stream"):
        async def ignore(_t, _p):
            pass
        answer = await agent.run(question, history, ignore, mode=api_mode)
        answer = re.sub(r"\s*<suivi>[\s\S]*?(</suivi>|$)", "", str(answer or "")).rstrip()
        return {"id": cid, "object": "chat.completion", "created": created, "model": "agent-ia",
                "choices": [{"index": 0, "message": {"role": "assistant", "content": answer}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}}

    from fastapi.responses import StreamingResponse
    queue: asyncio.Queue = asyncio.Queue()

    async def collect(event_type, payload):
        if event_type == "stream_chunk":
            await queue.put(payload)
        elif event_type == "final":
            await queue.put(payload)

    async def run_agent():
        try:
            await agent.run(question, history, collect, mode=api_mode)
        except Exception as e:
            await queue.put(f"\n[Erreur : {e}]")
        finally:
            await queue.put(None)

    def chunk(delta, finish=None):
        return "data: " + json.dumps({"id": cid, "object": "chat.completion.chunk", "created": created, "model": "agent-ia",
                                      "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]},
                                     ensure_ascii=False) + "\n\n"

    async def events():
        task = asyncio.create_task(run_agent())
        yield chunk({"role": "assistant"})
        try:
            while True:
                piece = await queue.get()
                if piece is None:
                    break
                yield chunk({"content": piece})
            yield chunk({}, "stop")
            yield "data: [DONE]\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(events(), media_type="text/event-stream")


# ---------- Apprentissage réel : leçons et avis 👍/👎 ----------

from tools.lessons import LessonStore, LESSON_PROMPT, parse_lesson  # noqa: E402
lessons = LessonStore(DATA / "memory" / "lecons.json")
agent.lessons = lessons
FEEDBACK_PATH = DATA / "memory" / "avis.jsonl"
CORRECTION_RE = re.compile(r"\b(c'?est faux|c'?est pas (ça|ca|juste|bon)|tu (t'?es|te) tromp|t'?as faux|tu as faux|erreur|"
                           r"incorrect|n'?importe quoi|pas du tout|non[ ,!.]+(c'?est|ce n'?est|il|elle|ça|ca)|"
                           r"je t'?ai (dit|demand)|ce n'?est pas ce que)", re.I)


async def learn_from(situation: str, source: str, context: str = "") -> dict | None:
    """Demande au modèle de tirer UNE leçon générale d'une erreur, puis la retient."""
    try:
        raw = await llm.chat([{"role": "user", "content": LESSON_PROMPT.format(situation=situation[:6000])}], think=False)
    except Exception:
        return None
    text, cat = parse_lesson(raw)
    item = lessons.add(text, cat, source, context)
    if item:
        try:
            await autonomous_runner._broadcast({"type": "ui_event", "action": "toast", "kind": "success",
                                                "text": "Leçon retenue : " + item["text"][:160]})
        except Exception:
            pass
    return item


@app.get("/lessons")
def lessons_list():
    return {"items": lessons.list(), "stats": lessons.stats()}


@app.post("/lessons")
def lessons_add(payload: dict):
    it = lessons.add((payload or {}).get("text", ""), (payload or {}).get("category", "général"), "toi")
    return {"ok": bool(it), "item": it, "result": "Leçon ajoutée." if it else "Écris une règle d'au moins quelques mots."}


@app.post("/lessons/{lid}")
def lessons_update(lid: str, payload: dict):
    p = payload or {}
    return {"ok": lessons.update(lid, text=p.get("text"), category=p.get("category"), enabled=p.get("enabled"))}


@app.delete("/lessons/{lid}")
def lessons_delete(lid: str):
    return {"ok": lessons.delete(lid)}


@app.post("/feedback")
async def feedback(payload: dict):
    """👍 / 👎 sur une réponse. Un 👎 (avec ou sans commentaire) devient une leçon."""
    p = payload or {}
    vote = "up" if p.get("vote") == "up" else "down"
    try:
        mood.event("thumbs_up" if vote == "up" else "thumbs_down")
    except Exception:
        pass
    q, a, c = str(p.get("question", ""))[:4000], str(p.get("answer", ""))[:6000], str(p.get("comment", ""))[:1000]
    try:
        FEEDBACK_PATH.parent.mkdir(parents=True, exist_ok=True)
        with FEEDBACK_PATH.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"ts": round(time.time()), "vote": vote, "q": q[:500], "comment": c, "model": llm.resolve_model()},
                               ensure_ascii=False) + "\n")
    except Exception:
        pass
    if vote == "up":
        return {"ok": True, "result": "Merci ! C'est noté."}
    situation = (f"Question de l'utilisateur :\n{q}\n\nTa réponse (jugée mauvaise par l'utilisateur) :\n{a}\n\n"
                 f"Ce qui n'allait pas selon lui : {c or '(pas de précision : devine la faiblesse principale)'}")
    asyncio.create_task(learn_from(situation, "avis 👎", q[:200]))
    return {"ok": True, "result": "Compris : j'en tire une leçon pour la suite."}


# ---------- Défis vérifiés (Labo → Défis) ----------

from tools.challenges import ChallengeRunner  # noqa: E402
from tools.assistants import Assistants  # noqa: E402
assistants = Assistants(DATA / "memory" / "assistants.json")
agent.assistants = assistants


@app.get("/assistants")
async def assistants_list():
    try:
        installed = [m["name"] for m in await llm.list_models()]
    except Exception:
        installed = []
    pinned = []
    try:
        pinned = [f"api:{p['id']}:{m}" for p in api_models.providers() if p.get("has_key") for m in (p.get("pinned") or [])]
    except Exception:
        pass
    return {"items": assistants.list(), "models": installed, "api": pinned, "email": email_tools.status()}


@app.get("/assistants/test")
def assistants_test(text: str = ""):
    return assistants.test(text)


@app.post("/assistants/new")
def assistants_new(payload: dict):
    p = payload or {}
    return assistants.create(p.get("name", ""), p.get("icon", "★"), p.get("desc", ""), p.get("keywords"), p.get("instructions", ""), p.get("model", ""))


@app.delete("/assistants/{aid}")
def assistants_delete(aid: str):
    return assistants.delete(aid)


@app.post("/assistants/{aid}")
def assistants_update(aid: str, payload: dict):
    p = payload or {}
    return assistants.update(aid, enabled=p.get("enabled"), model=p.get("model"), instructions=p.get("instructions"),
                             keywords=p.get("keywords"), actions_extra=p.get("actions_extra"), name=p.get("name"), icon=p.get("icon"), desc=p.get("desc"))


# ---------- Avatars 3D : catalogue, téléchargement, dossier Téléchargements ----------
# Catalogue intégré : Open Source Avatars (300+ modèles VRM gratuits, licences CC0 / CC-BY indiquées).
OSA_BASE = "https://raw.githubusercontent.com/ToxSam/open-source-avatars/main/data/"
AVATAR_HOSTS = ("arweave.net", "raw.githubusercontent.com", "github.com", "objects.githubusercontent.com", "ipfs.io", "dweb.link",
                "cloudflare-ipfs.com", "models.readyplayer.me", "api.readyplayer.me", "readyplayer.me", "gateway.pinata.cloud", "w3s.link",
                "nftstorage.link", "cdn.jsdelivr.net", "huggingface.co", "codeload.github.com")
_AV_CACHE = DATA / "memory" / "avatars_catalogue.json"


def _ipfs(u: str) -> str:
    u = str(u or "")
    return "https://ipfs.io/ipfs/" + u[7:] if u.startswith("ipfs://") else u


@app.get("/avatars/catalog")
async def avatars_catalog(refresh: bool = False):
    if _config_get("app.offline", False) and not _AV_CACHE.exists():
        return {"items": [], "error": "Mode hors connexion : le catalogue n'est pas encore en cache."}
    try:
        if not refresh and _AV_CACHE.exists() and time.time() - _AV_CACHE.stat().st_mtime < 86400:
            return json.loads(_AV_CACHE.read_text(encoding="utf-8"))
    except Exception:
        pass
    if _config_get("app.offline", False):
        return json.loads(_AV_CACHE.read_text(encoding="utf-8"))
    items, collections = [], []
    try:
        async with httpx.AsyncClient(timeout=30, follow_redirects=True) as c:
            projects = (await c.get(OSA_BASE + "projects.json")).json()
            async def one(p):
                try:
                    data = (await c.get(OSA_BASE + p["avatar_data_file"])).json()
                except Exception:
                    return []
                return [{"id": a.get("id"), "name": a.get("name") or a.get("description") or "Avatar", "collection": p.get("name", ""),
                         "creator": p.get("creator_id", ""), "license": p.get("license", ""), "thumb": _ipfs(a.get("thumbnail_url")),
                         "url": _ipfs(a.get("model_file_url")), "format": (a.get("format") or "VRM").upper(),
                         "voxel": _ipfs(((a.get("metadata") or {}).get("alternateModels") or {}).get("voxel_vrm") or "")}
                        for a in (data if isinstance(data, list) else data.get("avatars", []))
                        if a.get("model_file_url") and a.get("is_public", True) and not a.get("is_draft")]
            publics = [p for p in projects if p.get("is_public", True) and p.get("avatar_data_file")]
            for p, res in zip(publics, await asyncio.gather(*(one(p) for p in publics))):
                collections.append({"name": p.get("name", ""), "license": p.get("license", ""), "count": len(res), "desc": (p.get("description") or "")[:200]})
                items += res
    except Exception as e:
        if _AV_CACHE.exists():
            return json.loads(_AV_CACHE.read_text(encoding="utf-8"))
        return {"items": [], "error": f"Catalogue injoignable : {e}"}
    out = {"items": items, "collections": collections, "source": "Open Source Avatars (opensourceavatars.com)", "ts": time.time()}
    try:
        _AV_CACHE.parent.mkdir(parents=True, exist_ok=True)
        _AV_CACHE.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    except OSError:
        pass
    return out


@app.get("/avatars/download")
async def avatars_download(url: str):
    """Télécharge un modèle .vrm / .glb pour l'interface (qui le garde sur ce PC). Seulement des sites d'avatars connus."""
    if _config_get("app.offline", False):
        return JSONResponse({"error": "Mode hors connexion activé."}, 400)
    url = _ipfs(url.strip())
    host = urllib.parse.urlparse(url).hostname or ""
    if not url.startswith("https://") or not any(host == h or host.endswith("." + h) for h in AVATAR_HOSTS):
        return JSONResponse({"error": "Adresse non prise en charge : donne un lien direct .vrm / .glb (Open Source Avatars, Ready Player Me, GitHub, IPFS, Arweave…) ou importe le fichier."}, 400)
    if "readyplayer.me" in host and not url.lower().split("?")[0].endswith(".glb"):
        rid = url.rstrip("/").split("/")[-1].split("?")[0]
        url = f"https://models.readyplayer.me/{rid}.glb?morphTargets=ARKit,Oculus%20Visemes&textureAtlas=1024"
    try:
        async with httpx.AsyncClient(timeout=120, follow_redirects=True) as c:
            r = await c.get(url)
        data = r.content
    except Exception as e:
        return JSONResponse({"error": f"Téléchargement impossible : {e}"}, 502)
    if r.status_code != 200:
        return JSONResponse({"error": f"Le site a répondu {r.status_code}."}, 502)
    if len(data) > 150 * 1024 * 1024:
        return JSONResponse({"error": "Fichier trop gros (plus de 150 Mo)."}, 400)
    if data[:4] != b"glTF":
        return JSONResponse({"error": "Ce lien ne donne pas un modèle .vrm / .glb (c'est peut-être une page web : il faut le lien du fichier)."}, 400)
    name = urllib.parse.unquote(url.split("?")[0].rstrip("/").split("/")[-1])[:80]
    return Response(content=data, media_type="model/gltf-binary", headers={"X-Model-Name": urllib.parse.quote(name)})


from tools.model_market import Marketplace as ModelMarket  # noqa: E402
market = ModelMarket(DATA / "memory" / "model_market.json",
                     lambda: httpx.AsyncClient(timeout=120, follow_redirects=True, headers={"User-Agent": "NoctysAI/1.0 (+avatar marketplace)"}),
                     lambda: bool(_config_get("app.offline", False)))


agent.avatar_market = market
agent.conversations = conversations
agent.user_profile = user_profile
from tools.imagegen import ImageGen, STYLES as IMG_STYLES
imagegen = ImageGen(WORKSPACE)
agent.imagegen = imagegen


@app.get("/images/engines")
async def images_engines():
    return {"engines": await imagegen.engines(), "styles": list(IMG_STYLES.keys()), "offline": bool(_config_get("app.offline", False))}


@app.get("/images/gallery")
def images_gallery():
    return {"items": imagegen.gallery()}


@app.post("/images/generate")
async def images_generate(payload: dict):
    p = payload or {}
    eng = str(p.get("engine") or "auto")
    if _config_get("app.offline", False) and eng != "local":
        eng = "local"
    r = await imagegen.generate(str(p.get("prompt", "")), p.get("width", 1024), p.get("height", 1024), str(p.get("style", "")),
                                p.get("seed"), eng, str(p.get("negative", "")))
    return JSONResponse(r, 400) if r.get("error") else r


@app.post("/images/upload")
async def images_upload(request: Request):
    """Photo importée (corps brut) ou image retouchée dans l'éditeur. En-têtes : X-Filename, X-Note, X-Source."""
    from urllib.parse import unquote
    data = await request.body()
    r = imagegen.save_upload(data, unquote(request.headers.get("X-Filename", "")), unquote(request.headers.get("X-Note", "")),
                             "retouche" if request.headers.get("X-Source") else "import", unquote(request.headers.get("X-Source", "")))
    return JSONResponse(r, 400) if r.get("error") else r


@app.post("/images/transform")
async def images_transform(payload: dict):
    p = payload or {}
    r = await imagegen.transform(str(p.get("file", "")), str(p.get("prompt", "")), float(p.get("strength", 0.55)), str(p.get("style", "")))
    return JSONResponse(r, 400) if r.get("error") else r


@app.delete("/images/{name}")
def images_delete(name: str):
    return {"ok": imagegen.delete(name)}
from tools.reminders import Reminders
reminders = Reminders(DATA / "memory" / "reminders.json")
agent.reminders = reminders


@app.get("/models3d/sources")
def market_sources():
    return market.sources()


@app.get("/models3d/search")
async def market_search(source: str = "osa", q: str = "", cursor: str = "", license: str = "", characters: bool = True, animated: bool = False):
    try:
        r = await market.search(source, q, cursor, license, characters, animated)
        _thumb_prefetch(r.get("items") or [])
        return r
    except Exception as e:
        return {"items": [], "error": f"{source} injoignable : {e}"}


@app.post("/models3d/key")
async def market_key(payload: dict, request: Request):
    """Jeton gratuit d'une source (Sketchfab, Poly Pizza) : testé, chiffré, jamais renvoyé ni montré à l'IA."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    src, key = (payload or {}).get("source", ""), str((payload or {}).get("key", "")).strip()
    if not key:
        market.set_key(src, "")
        return {"ok": True, "result": "Clé retirée."}
    ok, msg = await market.test_key(src, key)
    if ok:
        market.set_key(src, key)
    return {"ok": ok, "result": msg}


THUMB_HOSTS = ("arweave.net", "media.sketchfab.com", "static.poly.pizza", "poly.pizza", "ipfs.io", "dweb.link", "raw.githubusercontent.com",
               "githubusercontent.com", "cdn.polyhaven.com", "w3s.link", "nftstorage.link", "gateway.pinata.cloud")
THUMB_DIR = DATA / "cache" / "thumbs"


_thumb_http = None
_thumb_inflight: dict = {}
_thumb_sem = asyncio.Semaphore(12)
IPFS_GATEWAYS = ("https://w3s.link/ipfs/", "https://dweb.link/ipfs/", "https://ipfs.io/ipfs/", "https://gateway.pinata.cloud/ipfs/")


def _thumb_client():
    """Un seul client réutilisé (connexions gardées ouvertes) au lieu d'une nouvelle connexion par image."""
    global _thumb_http
    if _thumb_http is None or _thumb_http.is_closed:
        _thumb_http = httpx.AsyncClient(timeout=httpx.Timeout(20, connect=6), follow_redirects=True, headers={"User-Agent": "NoctysAI/1.0"},
                                        limits=httpx.Limits(max_connections=24, max_keepalive_connections=24))
    return _thumb_http


def _thumb_small(data: bytes, ctype: str) -> tuple[bytes, str]:
    """Réduit la miniature à 320 px en WebP (souvent 20 à 50 fois plus léger que l'original d'Arweave / IPFS)."""
    if ctype == "image/gif":
        return data, ctype
    try:
        from PIL import Image
        import io as _io
        with Image.open(_io.BytesIO(data)) as im:
            im.thumbnail((320, 320))
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGBA")
            out = _io.BytesIO(); im.save(out, "WEBP", quality=80, method=4)
            if out.tell() < len(data):
                return out.getvalue(), "image/webp"
    except Exception:
        pass
    return data, ctype


async def _thumb_fetch(url: str) -> tuple[bytes, str] | None:
    """Télécharge une miniature ; pour IPFS, plusieurs passerelles en course : la première qui répond gagne."""
    urls = [url]
    if "/ipfs/" in url:
        cid = url.split("/ipfs/", 1)[1]
        urls = [g + cid for g in IPFS_GATEWAYS]
    c = _thumb_client()

    async def one(u):
        r = await c.get(u)
        ct = r.headers.get("content-type", "").split(";")[0]
        if r.status_code != 200 or not ct.startswith("image/") or len(r.content) > 12 * 1024 * 1024:
            raise ValueError("pas une image")
        return r.content, ct
    tasks = [asyncio.create_task(one(u)) for u in urls]
    try:
        for fut in asyncio.as_completed(tasks):
            try:
                return await fut
            except Exception:
                continue
    finally:
        for t in tasks:
            t.cancel()
    return None


async def _thumb_get(url: str) -> tuple[bytes, str] | None:
    import hashlib
    key = hashlib.sha1(url.encode()).hexdigest()
    THUMB_DIR.mkdir(parents=True, exist_ok=True)
    for f in THUMB_DIR.glob(key + ".*"):
        ext = f.suffix[1:]
        return f.read_bytes(), {"gif": "image/gif", "png": "image/png", "webp": "image/webp", "jpg": "image/jpeg"}.get(ext, "image/webp")
    if _config_get("app.offline", False):
        return None
    if key in _thumb_inflight:          # même image demandée deux fois : un seul téléchargement
        return await asyncio.shield(_thumb_inflight[key])

    async def work():
        async with _thumb_sem:
            got = await _thumb_fetch(url)
        if not got:
            return None
        data, ct = await asyncio.to_thread(_thumb_small, *got)
        ext = {"image/gif": "gif", "image/png": "png", "image/webp": "webp", "image/jpeg": "jpg"}.get(ct, "webp")
        (THUMB_DIR / f"{key}.{ext}").write_bytes(data)
        return data, ct
    fut = asyncio.ensure_future(work())
    _thumb_inflight[key] = fut
    try:
        return await fut
    finally:
        _thumb_inflight.pop(key, None)


def _thumb_ok(url: str) -> bool:
    host = urllib.parse.urlparse(url).hostname or ""
    return url.startswith("https://") and any(host == h or host.endswith("." + h) for h in THUMB_HOSTS)


def _thumb_prefetch(items: list) -> None:
    """Dès que la recherche répond, le serveur va chercher toutes les miniatures en parallèle (12 à la fois)."""
    for it in items[:60]:
        u = str(it.get("thumb") or "").replace("ipfs://", "https://ipfs.io/ipfs/")
        if u and _thumb_ok(u):
            asyncio.ensure_future(_thumb_get(u))


VRM_THUMB_HOSTS = ("raw.githubusercontent.com", "arweave.net", "ipfs.io", "w3s.link", "dweb.link")


async def _vrm_thumb_bytes(url: str) -> tuple[bytes, str] | None:
    """La photo intégrée dans un fichier .vrm (champ « thumbnail » du VRM), lue sans télécharger les 15 Mo du modèle :
    trois petites requêtes « Range » (en-tête, description JSON, puis l'image seule)."""
    import struct
    c = _thumb_client()
    async def rng(a, b):
        r = await c.get(url, headers={"Range": f"bytes={a}-{b}"})
        if r.status_code == 206:
            return r.content, False
        if r.status_code == 200:
            return r.content, True       # le serveur ignore Range : on a tout le fichier
        raise ValueError(r.status_code)
    head, full = await rng(0, 19)
    if head[:4] != b"glTF":
        return None
    jlen = struct.unpack("<I", head[12:16])[0]
    if full:
        blob = head
    else:
        blob = head + (await rng(20, 20 + jlen - 1))[0] if jlen > 0 else head
    J = json.loads(blob[20:20 + jlen].decode("utf-8", "replace"))
    ext = J.get("extensions", {})
    img_i = None
    if "VRMC_vrm" in ext:
        img_i = (ext["VRMC_vrm"].get("meta") or {}).get("thumbnailImage")
    elif "VRM" in ext:
        tex = (ext["VRM"].get("meta") or {}).get("texture")
        if tex is not None and tex >= 0 and tex < len(J.get("textures", [])):
            img_i = J["textures"][tex].get("source")
    if img_i is None or img_i >= len(J.get("images", [])):
        return None
    im = J["images"][img_i]
    bv = J["bufferViews"][im["bufferView"]]
    start = 20 + jlen + 8 + bv.get("byteOffset", 0)
    if full:
        data = blob[start:start + bv["byteLength"]]
    else:
        data = (await rng(start, start + bv["byteLength"] - 1))[0]
    return data, im.get("mimeType", "image/png")


@app.get("/models3d/vrmthumb")
async def market_vrm_thumb(url: str):
    import hashlib
    host = urllib.parse.urlparse(url).hostname or ""
    if not url.startswith("https://") or not any(host == h or host.endswith("." + h) for h in VRM_THUMB_HOSTS):
        return Response(status_code=404)
    key = "vrm-" + hashlib.sha1(url.encode()).hexdigest()
    THUMB_DIR.mkdir(parents=True, exist_ok=True)
    for f in THUMB_DIR.glob(key + ".*"):
        return Response(content=f.read_bytes(), media_type="image/webp" if f.suffix == ".webp" else "image/png",
                        headers={"Cache-Control": "public, max-age=2592000, immutable"})
    if _config_get("app.offline", False):
        return Response(status_code=404)
    try:
        async with _thumb_sem:
            got = await _vrm_thumb_bytes(url)
    except Exception:
        got = None
    if not got:
        return Response(status_code=404)
    data, ct = await asyncio.to_thread(_thumb_small, *got)
    (THUMB_DIR / (key + (".webp" if ct == "image/webp" else ".png"))).write_bytes(data)
    return Response(content=data, media_type=ct, headers={"Cache-Control": "public, max-age=2592000, immutable"})


@app.get("/models3d/thumb")
async def market_thumb(url: str):
    """Miniatures des modèles : passées par le serveur (connexions réutilisées, passerelles IPFS en course), réduites en
    WebP 320 px et gardées en cache disque — la deuxième fois elles s'affichent instantanément, même hors connexion."""
    url = url.replace("ipfs://", "https://ipfs.io/ipfs/")
    if not _thumb_ok(url):
        return Response(status_code=404)
    try:
        got = await _thumb_get(url)
    except Exception:
        got = None
    if not got:
        return Response(status_code=404)
    return Response(content=got[0], media_type=got[1], headers={"Cache-Control": "public, max-age=2592000, immutable"})


@app.get("/models3d/download")
async def market_download(source: str, id: str = "", url: str = ""):
    try:
        data, kind = await market.download(source, id, url)
    except PermissionError as e:
        return JSONResponse({"error": str(e), "needs_key": True}, 401)
    except Exception as e:
        return JSONResponse({"error": str(e)}, 502)
    return Response(content=data, media_type="model/gltf-binary", headers={"X-Model-Kind": kind})


@app.post("/models3d/convert")
async def market_convert(request: Request, path: str = "", name: str = ""):
    """Importer n'importe quoi : .zip (VRoid Hub, Booth, itch.io…), dossier .gltf + fichiers, .obj, .vrm/.glb.
    Corps brut (un fichier) ou JSON {"files": {"chemin": "base64"}} (plusieurs fichiers d'un dossier)."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    from tools.gltf_pack import convert_bytes, convert_files, ConvertError
    try:
        if path:   # fichier trouvé dans Téléchargements / Bureau / Documents
            p = Path(path).resolve()
            allowed = [_downloads_dir(), Path.home() / "Desktop", Path.home() / "Bureau", Path.home() / "Documents"]
            if not any(str(p).startswith(str(a.resolve())) for a in allowed):
                return JSONResponse({"error": "Fichier non autorisé."}, 403)
            data, fname = await asyncio.to_thread(p.read_bytes), p.name
            glb, out_name, notes = await asyncio.to_thread(convert_bytes, data, fname)
        elif (request.headers.get("content-type") or "").startswith("application/json"):
            body = await request.json()
            files = {k: base64.b64decode(v) for k, v in (body.get("files") or {}).items()}
            glb, out_name, notes = await asyncio.to_thread(convert_files, files)
        else:
            data = await request.body()
            glb, out_name, notes = await asyncio.to_thread(convert_bytes, data, urllib.parse.unquote(request.headers.get("X-Filename", name or "modele.zip")))
    except ConvertError as e:
        return JSONResponse({"error": str(e)}, 400)
    except Exception as e:
        return JSONResponse({"error": f"Conversion impossible : {e}"}, 400)
    return Response(content=glb, media_type="model/gltf-binary",
                    headers={"X-Model-Name": urllib.parse.quote(out_name), "X-Model-Notes": urllib.parse.quote(notes[:1200])})


def _downloads_dir() -> Path:
    if sys.platform == "win32":
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders") as k:
                return Path(winreg.QueryValueEx(k, "{374DE290-123F-4565-9164-39C4925E467B}")[0])
        except OSError:
            pass
    return Path.home() / "Downloads"


_vrm_titles: dict[tuple, str] = {}


def _vrm_title(path: str, ts: float) -> str:
    """Nom donné au personnage par son auteur (les fichiers de VRoid Hub s'appellent « 4562822029642472766.vrm »)."""
    key = (path, ts)
    if key not in _vrm_titles:
        name = ""
        try:
            with open(path, "rb") as f:
                head = f.read(20)
                size = int.from_bytes(head[12:16], "little")
                if head[:4] == b"glTF" and 0 < size < 40_000_000:
                    ext = json.loads(f.read(size)).get("extensions") or {}
                    name = ((ext.get("VRM") or {}).get("meta") or {}).get("title") or ((ext.get("VRMC_vrm") or {}).get("meta") or {}).get("name") or ""
        except (OSError, ValueError):
            pass
        _vrm_titles[key] = str(name)[:80]
    return _vrm_titles[key]


@app.get("/avatars/local")
def avatars_local():
    """Modèles .vrm / .glb trouvés dans Téléchargements, Bureau et Documents (les plus récents d'abord)."""
    found = []
    for folder in {_downloads_dir(), Path.home() / "Desktop", Path.home() / "Bureau", Path.home() / "Documents", Path.home() / "Documents" / "VRoid"}:
        try:
            for p in folder.rglob("*"):
                if p.suffix.lower() in (".vrm", ".glb") and p.is_file() and p.stat().st_size < 150 * 1024 * 1024:
                    found.append({"name": p.name, "path": str(p), "size": p.stat().st_size, "ts": p.stat().st_mtime, "folder": folder.name})
                elif p.suffix.lower() == ".zip" and p.is_file() and p.stat().st_size < 300 * 1024 * 1024 and time.time() - p.stat().st_mtime < 90 * 86400:
                    try:   # un .zip qui contient un modèle (Booth, VRoid Hub, itch.io…)
                        import zipfile
                        with zipfile.ZipFile(p) as z:
                            if any(n.lower().endswith((".vrm", ".glb", ".gltf", ".obj", ".zip")) for n in z.namelist()[:400]):
                                found.append({"name": p.name, "path": str(p), "size": p.stat().st_size, "ts": p.stat().st_mtime, "folder": folder.name, "zip": True})
                    except Exception:
                        pass
                if len(found) > 200:
                    break
        except OSError:
            continue
    found.sort(key=lambda x: -x["ts"])
    for x in [x for x in found if x["name"].lower().endswith(".vrm")][:12]:
        x["title"] = _vrm_title(x["path"], x["ts"])
    return {"items": found[:60], "downloads": str(_downloads_dir())}


@app.get("/avatars/local/file")
def avatars_local_file(path: str, request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    p = Path(path)
    allowed = [_downloads_dir(), Path.home() / "Desktop", Path.home() / "Bureau", Path.home() / "Documents"]
    try:
        rp = p.resolve()
        if p.suffix.lower() not in (".vrm", ".glb") or not any(str(rp).startswith(str(a.resolve())) for a in allowed):
            return JSONResponse({"error": "Fichier non autorisé."}, 403)
        return FileResponse(str(rp), media_type="model/gltf-binary")
    except OSError as e:
        return JSONResponse({"error": str(e)}, 404)


# Mode hors connexion : lu à chaque appel (le réglage change sans redémarrer)
llm.offline_check = lambda: bool(_config_get("app.offline", False))
try:
    type(logos).offline = property(lambda self: bool(_config_get("app.offline", False)))
except Exception:
    pass
challenges = ChallengeRunner(DATA / "memory" / "defis.json", agent, llm, shell_tools.run_python, learn_from,
                             autonomous_runner._broadcast)
agent.challenges = challenges


async def _challenge_model(avoid: str = "") -> tuple[str, str]:
    """Modèle des défis : celui que tu as choisi, sinon celui de la conversation. Après une vraie panne (avoid), un plus léger."""
    try:
        sizes = {x["name"]: float(x.get("size_gb") or 0) for x in await llm.list_models()}
    except Exception:
        return "", ""
    if not avoid:
        choice = str(_config_get("challenges.model", "auto") or "auto")
        if choice in sizes or choice.startswith("api:"):
            return choice, ""
        fast = (await model_for_mode("rapide"))[0]
        return (fast if fast in sizes else llm.resolve_model()), ""
    lighter = sorted((n for n in sizes if "embed" not in n.lower() and 1.5 <= sizes[n] < sizes.get(avoid, 99) - 1), key=lambda n: -sizes[n])
    if not lighter:
        return "", ""
    return lighter[0], f"« {avoid} » s'est arrêté : les défis continuent avec « {lighter[0]} »."


challenges.pick_model = _challenge_model


@app.get("/challenges")
def challenges_list():
    return challenges.summary()


@app.post("/challenges/run")
async def challenges_run(payload: dict):
    p = payload or {}
    ids = [str(x) for x in (p.get("ids") or [])]
    if p.get("all_unsolved"):
        ids = [i["id"] for i in challenges.summary()["items"] if not i["solved"]]
    return challenges.start(ids, bool(p.get("retry", True)))


@app.post("/challenges/stop")
def challenges_stop():
    return {"ok": challenges.stop(), "result": "Arrêt après le défi en cours."}


@app.post("/challenges/custom")
def challenges_custom(payload: dict):
    p = payload or {}
    try:
        ch = challenges.add_custom(p.get("title", ""), p.get("prompt", ""), p.get("kind", "number"),
                                   p.get("answer", ""), p.get("tests", ""), p.get("level", 1))
    except ValueError as e:
        return {"ok": False, "result": str(e)}
    return {"ok": True, "result": "Défi ajouté.", "item": ch}


@app.delete("/challenges/custom/{cid}")
def challenges_custom_delete(cid: str):
    return {"ok": challenges.delete_custom(cid)}


@app.post("/challenges/reset")
def challenges_reset():
    challenges.reset()
    return {"ok": True, "result": "Progression remise à zéro (les leçons apprises sont gardées)."}


# ---------- Entraînement automatique quand personne n'utilise l'IA ----------

LAST_ACTIVITY = {"ts": time.time()}
AUTO_TRAIN_MARK = DATA / "memory" / ".entrainement_auto"


def _touch_activity():
    LAST_ACTIVITY["ts"] = time.time()


# ---------- Fermer la fenêtre = tout arrêter ----------
# Quand plus aucune fenêtre de l'interface n'est ouverte pendant 20 s (le temps d'un rechargement de page),
# on arrête tout comme le bouton ⏻ : programmes, VM, modèle, puis Ollama et Docker (réglables).
APP_STATE = {"started": time.time(), "ui_seen": False, "no_ui_since": None, "closing": False, "page_at": 0.0}


async def _reminders_loop():
    """Toutes les 10 s : envoie à l'interface les rappels arrivés à échéance (gardés si aucune fenêtre n'est ouverte)."""
    while True:
        await asyncio.sleep(10)
        try:
            tg = telegram_bot.running() and telegram_bot.state == "en ligne"
            if not autonomous_runner.subscribers and not tg:
                continue
            for it in reminders.due():
                sent = await telegram_bot.notify(f"⏰ Rappel : {it['text']}", "reminders") if tg else False
                if autonomous_runner.subscribers:
                    await autonomous_runner._broadcast({"type": "reminder", "payload": it})
                    sent = True
                if sent:
                    reminders.delivered(it["id"])
        except Exception:
            pass


@app.get("/reminders")
def reminders_list(all: bool = False):
    return {"items": reminders.list(include_done=all)}


@app.post("/reminders")
async def reminders_add(request: Request):
    body = await request.json()
    r = reminders.add(body.get("text", ""), body.get("when", ""), body.get("repeat", ""))
    return JSONResponse(r, 400) if r.get("error") else r


@app.post("/reminders/{rid}/snooze")
async def reminders_snooze(rid: str, minutes: int = 10):
    it = reminders.snooze(rid, minutes)
    return {"ok": bool(it), "item": it}


@app.delete("/reminders/{rid}")
def reminders_delete(rid: str):
    return {"ok": reminders.cancel(rid)}


async def _close_watch_loop():
    while True:
        await asyncio.sleep(3)
        try:
            n = _interfaces()
            if n:
                APP_STATE["ui_seen"], APP_STATE["no_ui_since"] = True, None
                continue
            if not APP_STATE["ui_seen"] or not _config_get("app.stop_on_close", True) or APP_STATE["closing"] or time.time() - APP_STATE["page_at"] < 20:
                continue
            APP_STATE["no_ui_since"] = APP_STATE["no_ui_since"] or time.time()
            if time.time() - APP_STATE["no_ui_since"] >= 20:
                _log_startup("fermeture", "fenêtre fermée : arrêt complet")
                await system_shutdown({"close_window": False, "fenetre": True,
                                       "stop_ollama": bool(_config_get("app.close_stop_ollama", True)),
                                       "stop_docker": bool(_config_get("app.close_stop_docker", True))})
        except Exception as e:
            _log_startup("surveillance de fermeture", e)


@app.post("/app/closing")
async def app_closing():
    """Signal envoyé par la page quand on ferme la fenêtre : le délai de 20 s démarre tout de suite."""
    APP_STATE["no_ui_since"] = APP_STATE["no_ui_since"] or time.time()
    return {"ok": True}


async def _idle_training_loop():
    """Réglage agent.idle_training : après 30 min sans message, l'IA s'entraîne sur ses défis ratés ou jamais tentés
    (6 au plus, une session par jour). Ses erreurs deviennent des leçons."""
    await asyncio.sleep(120)
    while True:
        try:
            today = time.strftime("%Y-%m-%d")
            done_today = AUTO_TRAIN_MARK.exists() and AUTO_TRAIN_MARK.read_text(encoding="utf-8").strip() == today
            idle = time.time() - LAST_ACTIVITY["ts"] > 30 * 60
            if (_config_get("agent.idle_training", False) and idle and not done_today and not challenges.state["running"]
                    and not autonomous_runner.is_learning_active()):
                items = challenges.summary()["items"]
                failed = [i["id"] for i in items if i["attempts"] and not i["solved"]]
                fresh = [i["id"] for i in items if not i["attempts"]]
                ids = (failed + fresh)[:6]
                if ids:
                    AUTO_TRAIN_MARK.parent.mkdir(parents=True, exist_ok=True)
                    AUTO_TRAIN_MARK.write_text(today, encoding="utf-8")
                    if challenges.start(ids, True).get("ok"):
                        challenges.state["auto"] = True
        except Exception:
            pass
        await asyncio.sleep(300)


# ---------- Statistiques d'usage (onglet Système → Statistiques) ----------

USAGE_PATH = DATA / "memory" / "usage.jsonl"


TOOLS_PATH = DATA / "memory" / "outils.jsonl"


def _log_usage(model, tokens, tps, kind="chat", steps=1, secs=None):
    """Une ligne par réponse : de quoi dessiner l'activité, les modèles préférés et leur vitesse. Rien d'autre."""
    try:
        USAGE_PATH.parent.mkdir(parents=True, exist_ok=True)
        with USAGE_PATH.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"ts": round(time.time()), "model": str(model)[:120], "tokens": int(tokens or 0),
                                "tps": float(tps or 0), "kind": str(kind)[:20], "steps": int(steps or 1),
                                "secs": round(float(secs), 1) if secs else None}) + "\n")
    except Exception:
        pass


def _log_tool(tool: str, ok: bool, secs: float):
    try:
        TOOLS_PATH.parent.mkdir(parents=True, exist_ok=True)
        with TOOLS_PATH.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"ts": round(time.time()), "tool": str(tool)[:60], "ok": bool(ok), "secs": round(float(secs), 2)}) + "\n")
    except Exception:
        pass


agent.on_tool_logged = _log_tool


def _read_jsonl(path: Path, since: float, limit: int = 60000) -> list[dict]:
    rows = []
    try:
        for line in path.read_text(encoding="utf-8").splitlines()[-limit:]:
            try:
                r = json.loads(line)
            except Exception:
                continue
            if r.get("ts", 0) >= since:
                rows.append(r)
    except FileNotFoundError:
        pass
    return rows


@app.get("/usage/export.csv")
def usage_export():
    """Toutes les réponses enregistrées, en CSV (ouvrable dans Excel)."""
    from fastapi.responses import Response
    rows = _read_jsonl(USAGE_PATH, 0)
    lines = ["date;heure;modele;tokens;tokens_par_s;secondes;etapes;type"]
    for r in rows:
        lt = time.localtime(r.get("ts", 0))
        lines.append(";".join([time.strftime("%Y-%m-%d", lt), time.strftime("%H:%M", lt), str(r.get("model", "")).replace(";", ","),
                               str(r.get("tokens", 0)), str(r.get("tps", "")).replace(".", ","), str(r.get("secs") or "").replace(".", ","),
                               str(r.get("steps", 1)), str(r.get("kind", ""))]))
    return Response("\ufeff" + "\n".join(lines), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": "attachment; filename=noctysai-statistiques.csv"})


@app.get("/usage/session")
def usage_session():
    """La session en cours (depuis le lancement de l'IA) + quelques records et faits amusants sur toute l'histoire."""
    since = APP_STATE["started"]
    rows = _read_jsonl(USAGE_PATH, since)
    tools = _read_jsonl(TOOLS_PATH, since)
    allrows = _read_jsonl(USAGE_PATH, 0)
    tps = [r["tps"] for r in rows if r.get("tps")]
    secs = [r["secs"] for r in rows if r.get("secs")]
    per_model: dict[str, int] = {}
    for r in rows:
        per_model[r.get("model", "?")] = per_model.get(r.get("model", "?"), 0) + 1
    per_tool: dict[str, list] = {}
    for t in tools:
        per_tool.setdefault(t.get("tool", "?"), []).append(t)
    records = {}
    if allrows:
        longest = max(allrows, key=lambda r: r.get("tokens", 0))
        fastest = max(allrows, key=lambda r: r.get("tps", 0) or 0)
        days: dict[str, int] = {}
        for r in allrows:
            d = time.strftime("%Y-%m-%d", time.localtime(r.get("ts", 0)))
            days[d] = days.get(d, 0) + 1
        best_day = max(days.items(), key=lambda kv: kv[1])
        records = {"longest_tokens": longest.get("tokens", 0), "longest_model": longest.get("model", ""),
                   "fastest_tps": round(fastest.get("tps", 0) or 0, 1), "fastest_model": fastest.get("model", ""),
                   "best_day": best_day[0], "best_day_answers": best_day[1], "total_answers": len(allrows),
                   "total_tokens": sum(r.get("tokens", 0) for r in allrows), "first_day": min(days)}
    return {
        "started": since, "uptime_s": round(time.time() - since), "answers": len(rows),
        "tokens": sum(r.get("tokens", 0) for r in rows),
        "avg_tps": round(sum(tps) / len(tps), 1) if tps else None,
        "avg_secs": round(sum(secs) / len(secs), 1) if secs else None,
        "tool_calls": len(tools), "tool_ok": sum(1 for t in tools if t.get("ok")),
        "models": sorted(({"model": m, "answers": n} for m, n in per_model.items()), key=lambda x: -x["answers"]),
        "tools": sorted(({"tool": k, "calls": len(v), "ok": sum(1 for x in v if x.get("ok"))} for k, v in per_tool.items()),
                        key=lambda x: -x["calls"])[:8],
        "timeline": [{"ts": r.get("ts"), "tokens": r.get("tokens", 0), "secs": r.get("secs")} for r in rows[-60:]],
        "loaded": llm.resolve_model(), "records": records,
    }


@app.get("/usage/summary")
def usage_summary(days: int = 30):
    days = max(1, min(365, int(days)))
    since = time.time() - days * 86400
    rows = []
    try:
        for line in USAGE_PATH.read_text(encoding="utf-8").splitlines()[-50000:]:
            try:
                r = json.loads(line)
            except Exception:
                continue
            if r.get("ts", 0) >= since:
                rows.append(r)
    except FileNotFoundError:
        pass
    per_day: dict[str, dict] = {}
    per_model: dict[str, dict] = {}
    hours = [0] * 24
    for r in rows:
        lt = time.localtime(r["ts"])
        d = time.strftime("%Y-%m-%d", lt)
        pd = per_day.setdefault(d, {"day": d, "answers": 0, "tokens": 0})
        pd["answers"] += 1
        pd["tokens"] += r.get("tokens", 0)
        pm = per_model.setdefault(r.get("model", "?"), {"model": r.get("model", "?"), "answers": 0, "tokens": 0, "tps_sum": 0.0, "tps_n": 0})
        pm["answers"] += 1
        pm["tokens"] += r.get("tokens", 0)
        if r.get("tps"):
            pm["tps_sum"] += r["tps"]
            pm["tps_n"] += 1
        hours[lt.tm_hour] += 1
    series = []
    for i in range(days - 1, -1, -1):
        d = time.strftime("%Y-%m-%d", time.localtime(time.time() - i * 86400))
        series.append(per_day.get(d, {"day": d, "answers": 0, "tokens": 0}))
    models = sorted(({"model": m["model"], "answers": m["answers"], "tokens": m["tokens"],
                      "tps": round(m["tps_sum"] / m["tps_n"], 1) if m["tps_n"] else None} for m in per_model.values()),
                    key=lambda x: -x["answers"])
    streak = 0
    for pdx in reversed(series):
        if pdx["answers"]:
            streak += 1
        else:
            break
    convs = conversations.list_conversations()
    # Outils : appels, réussite, durée
    trows = _read_jsonl(TOOLS_PATH, since)
    per_tool: dict[str, dict] = {}
    for r in trows:
        t = per_tool.setdefault(r.get("tool", "?"), {"tool": r.get("tool", "?"), "calls": 0, "ok": 0, "secs": 0.0})
        t["calls"] += 1
        t["ok"] += 1 if r.get("ok") else 0
        t["secs"] += r.get("secs") or 0
    tools = sorted(({"tool": t["tool"], "calls": t["calls"], "ok_rate": round(100 * t["ok"] / t["calls"]),
                     "avg_secs": round(t["secs"] / t["calls"], 1)} for t in per_tool.values()), key=lambda x: -x["calls"])
    # Satisfaction (👍 / 👎) et apprentissage
    frows = _read_jsonl(FEEDBACK_PATH, since)
    up = sum(1 for r in frows if r.get("vote") == "up")
    down = sum(1 for r in frows if r.get("vote") == "down")
    try:
        chs = challenges.summary()
        learning = {"lessons": lessons.stats()["total"], "xp": chs["xp"], "title": chs["title"], "solved": chs["solved"],
                    "total": chs["total"], "success_rate": chs["success_rate"]}
    except Exception:
        learning = {}
    secs = sorted(r["secs"] for r in rows if r.get("secs"))
    api_n = sum(1 for r in rows if str(r.get("model", "")).startswith("api:"))
    for m in models:
        ms = [r["secs"] for r in rows if r.get("model") == m["model"] and r.get("secs")]
        m["avg_secs"] = round(sum(ms) / len(ms), 1) if ms else None
    return {"tools": tools[:14], "tool_calls": len(trows),
            "tool_ok_rate": round(100 * sum(1 for r in trows if r.get("ok")) / len(trows)) if trows else None,
            "feedback": {"up": up, "down": down, "rate": round(100 * up / (up + down)) if up + down else None},
            "learning": learning, "local_api": {"local": len(rows) - api_n, "api": api_n},
            "avg_secs": round(sum(secs) / len(secs), 1) if secs else None, "median_secs": secs[len(secs) // 2] if secs else None,
            "days": days, "answers": len(rows), "tokens": sum(r.get("tokens", 0) for r in rows),
            "series": series, "models": models[:12], "hours": hours, "streak": streak,
            "conversations": len(convs),
            "avg_tps": round(sum(r.get("tps", 0) for r in rows if r.get("tps")) / max(1, sum(1 for r in rows if r.get("tps"))), 1)}


# ---------- Arène : le même message à deux modèles, côte à côte ----------

@app.post("/arena/stream")
async def arena_stream(payload: dict):
    """Réponse brute d'un modèle (sans outils), en flux SSE : morceaux, réflexion, puis mesures."""
    from fastapi.responses import StreamingResponse
    p = payload or {}
    model = str(p.get("model") or "").strip()
    prompt = str(p.get("prompt") or "").strip()
    if not model or not prompt:
        return {"error": "Choisis un modèle et écris une question."}
    system = str(p.get("system") or "").strip() or (
        "Tu es un assistant expert. Réponds en français, de façon exacte, claire et utile, la réponse d'abord.")
    think = p.get("think")
    think = None if think is None else bool(think)
    messages = [{"role": "system", "content": system}, {"role": "user", "content": prompt[:20000]}]

    async def events():
        t0 = time.time()
        first = None
        chars = 0
        thoughts = []
        queue: asyncio.Queue = asyncio.Queue()

        def on_thinking(txt):
            thoughts.append(txt)
            queue.put_nowait(txt)
        try:
            llm.last_stats = None
            async for chunk in llm.stream_chat(messages, model=model, think=think, on_thinking=on_thinking):
                while not queue.empty():
                    yield "data: " + json.dumps({"t": "think", "d": queue.get_nowait()}, ensure_ascii=False) + "\n\n"
                if not chunk:
                    continue
                if first is None:
                    first = time.time()
                chars += len(chunk)
                yield "data: " + json.dumps({"t": "chunk", "d": chunk}, ensure_ascii=False) + "\n\n"
            st = llm.last_stats or {}
            total = time.time() - t0
            gen = max(0.001, time.time() - (first or t0))
            tokens = st.get("tokens") or max(1, round(chars / 4))
            tps = st.get("tokens_per_s") or round(tokens / gen, 1)
            yield "data: " + json.dumps({"t": "done", "ms": round(total * 1000), "first_ms": round(((first or time.time()) - t0) * 1000),
                                         "tokens": tokens, "tps": tps, "chars": chars,
                                         "approx": bool(st.get("approx")) or not st.get("tokens")}) + "\n\n"
            _log_usage(model, tokens, tps, "arene")
        except Exception as e:
            yield "data: " + json.dumps({"t": "error", "d": str(e)[:400]}, ensure_ascii=False) + "\n\n"

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})


JUDGE_PROMPT = """Tu es un juge impartial et exigeant. Compare ces réponses à la même question.

Question :
{question}

{answers}

Note chaque réponse sur 10 selon : exactitude (le plus important : traque les erreurs factuelles et de calcul),
utilité, clarté, complétude, respect exact de la demande. Ignore la longueur pour elle-même et l'ordre de présentation.
Réponds UNIQUEMENT en JSON valide :
{{"scores": [{{"label": "A", "note": 8.5, "forces": "…", "faiblesses": "…"}}, …],
 "winner": "A" (ou "égalité"), "verdict": "deux phrases qui justifient le choix"}}"""


@app.post("/arena/judge")
async def arena_judge(payload: dict):
    """Un modèle juge note les réponses de l'arène (à l'aveugle : il ne voit que les lettres A, B, C, D)."""
    p = payload or {}
    q = str(p.get("prompt", ""))[:6000]
    answers = [a for a in (p.get("answers") or []) if str(a.get("text", "")).strip()][:4]
    if len(answers) < 2 or not q:
        return {"error": "Il faut la question et au moins deux réponses."}
    block = "\n\n".join(f"### Réponse {a.get('label')}\n{str(a.get('text'))[:7000]}" for a in answers)
    judge = str(p.get("judge") or "") or None
    try:
        raw = await llm.chat([{"role": "user", "content": JUDGE_PROMPT.format(question=q, answers=block)}], model=judge, think=False)
    except Exception as e:
        return {"error": f"Le juge n'a pas pu répondre : {e}"}
    raw = re.sub(r"<think>[\s\S]*?</think>", "", raw or "")
    m = re.search(r"\{[\s\S]*\}", raw)
    try:
        data = json.loads(m.group(0)) if m else None
    except Exception:
        data = None
    if not data or not isinstance(data.get("scores"), list):
        return {"error": "Le juge n'a pas rendu un verdict lisible. Réessaie, ou choisis un autre modèle juge.", "raw": raw[:500]}
    data["judge"] = judge or llm.resolve_model()
    return data


# ---------- Conversations (historique persistant, multi-sessions) ----------

@app.get("/conversations")
def list_conversations(archived: int = 0):
    return {"conversations": conversations.list_conversations(archived=bool(archived)), "current_id": conversations.current_id}


_CONV_ID = re.compile(r"^[A-Za-z0-9_-]{1,40}$")


@app.get("/conversations/keep")
def conversations_keep():
    """Garde des conversations : corbeille, archives, nombre de versions gardées."""
    return {"trash": conversations.trash_list(), "archived": conversations.list_conversations(archived=True),
            "trash_days": 30, "total": len(conversations.list_conversations(archived=None))}


@app.post("/conversations/trash/{conv_id}/restore")
def conversations_restore(conv_id: str):
    return {"ok": bool(_CONV_ID.match(conv_id)) and conversations.restore(conv_id)}


@app.post("/conversations/trash/purge")
def conversations_purge(request: Request, payload: dict | None = None):
    if not _ui_only(request):
        return {"ok": False, "result": "Seulement depuis l'interface."}
    cid = (payload or {}).get("id")
    if cid and not _CONV_ID.match(str(cid)):
        return {"ok": False}
    return {"ok": True, "deleted": conversations.purge_trash(conv_id=cid or None)}


@app.get("/conversations/export-all")
def conversations_export_all(trash: int = 0):
    """Toutes les conversations dans un .zip : JSON (réimportable) + Markdown (lisible partout)."""
    import io as _io, zipfile as _zip
    from fastapi.responses import Response
    buf = _io.BytesIO()
    with _zip.ZipFile(buf, "w", _zip.ZIP_DEFLATED) as z:
        for d in conversations.all_data(include_trash=bool(trash)):
            cid = str(d.get("id", "x"))
            z.writestr(f"json/{cid}.json", json.dumps(d, ensure_ascii=False, indent=2))
            lines = [f"# {d.get('title', 'Conversation')}", ""]
            for m in d.get("messages", []):
                lines += ["### " + ("Toi" if m.get("role") == "user" else "IA"), "", str(m.get("content", "")), ""]
            safe = re.sub(r"[^\w\-]+", "_", d.get("title", "conversation")).strip("_")[:50] or "conversation"
            z.writestr(f"markdown/{safe}-{cid}.md", "\n".join(lines))
    name = f"NoctysAI-conversations-{time.strftime('%Y-%m-%d')}.zip"
    return Response(buf.getvalue(), media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.post("/conversations/import")
async def conversations_import(request: Request):
    """Réimporte un .zip produit par « Tout exporter » (ou un .json seul). Rien n'est écrasé : doublons renommés."""
    if not _ui_only(request):
        return {"ok": False, "result": "Seulement depuis l'interface."}
    import io as _io, zipfile as _zip
    raw = await request.body()
    items = []
    try:
        if raw[:2] == b"PK":
            with _zip.ZipFile(_io.BytesIO(raw)) as z:
                for n in z.namelist():
                    if n.endswith(".json") and z.getinfo(n).file_size < 50_000_000:
                        items.append(json.loads(z.read(n).decode("utf-8")))
        else:
            items.append(json.loads(raw.decode("utf-8")))
    except Exception as e:
        return {"ok": False, "result": f"Fichier illisible : {e}"}
    n = 0
    for d in items:
        if not isinstance(d, dict) or not isinstance(d.get("messages"), list):
            continue
        cid = str(d.get("id") or "")
        if not _CONV_ID.match(cid) or conversations._path(cid).exists():
            cid = str(uuid.uuid4())[:8]
        msgs = [{"role": m.get("role") if m.get("role") in ("user", "assistant") else "assistant",
                 "content": str(m.get("content", "")), **({"ts": m["ts"]} if isinstance(m.get("ts"), (int, float)) else {})}
                for m in d["messages"] if isinstance(m, dict)]
        conversations._write(conversations._path(cid), {"id": cid, "title": str(d.get("title") or "Conversation importée")[:120],
                             "messages": msgs, "project": None, "created_at": d.get("created_at") or time.time(),
                             "updated_at": d.get("updated_at") or time.time()})
        n += 1
    return {"ok": True, "imported": n, "result": f"{n} conversation(s) importée(s)."}


@app.get("/conversations/{conv_id}/versions")
def conversation_versions(conv_id: str):
    if not _CONV_ID.match(conv_id):
        return {"versions": []}
    return {"versions": conversations.versions(conv_id)}


@app.post("/conversations/{conv_id}/versions/{vid}/restore")
def conversation_version_restore(conv_id: str, vid: str):
    ok = bool(_CONV_ID.match(conv_id)) and conversations.restore_version(conv_id, vid)
    return {"ok": ok, "result": "Version restaurée (la version actuelle a été gardée)." if ok else "Version introuvable."}


@app.post("/conversations/new")
def new_conversation(payload: dict | None = None):
    pid = (payload or {}).get("project") or None
    if pid and not projects.get(pid):
        pid = None
    tpl = conv_templates.get(str((payload or {}).get("template") or "")) if (payload or {}).get("template") else None
    data = conversations.create_conversation(title=tpl["name"] if tpl else None, project=pid)
    if tpl:   # modèle de conversation : consigne gardée toute la conversation + premier message de l'IA
        d = conversations._load(data["id"])
        d["template"] = {k: tpl[k] for k in ("id", "name", "icon", "prompt", "mode")}
        if tpl.get("first"):
            d["messages"].append({"role": "assistant", "content": tpl["first"], "ts": round(time.time())})
        conversations._save(d)
        data = d
    return data


# ---------- Projets (espaces de travail) ----------

from projects import ProjectStore  # noqa: E402
projects = ProjectStore(DATA / "memory" / "projets.json", DATA / CONFIG["workspace_dir"])
from tools.conv_templates import ConversationTemplates  # noqa: E402
conv_templates = ConversationTemplates(DATA / "memory" / "modeles_conversation.json")


def _conversation_context() -> str:
    out = projects.context(conversations.current_project())
    try:
        t = (conversations._load(conversations.current_id) or {}).get("template")
        if t and t.get("prompt"):
            out += f"\n\nRÔLE DE CETTE CONVERSATION ({t.get('name', '')}) — à tenir jusqu'au bout :\n{t['prompt']}\n"
    except Exception:
        pass
    return out


agent.project_context = _conversation_context


@app.get("/templates")
def templates_list():
    return {"templates": conv_templates.all()}


@app.post("/templates")
def templates_save(payload: dict):
    try:
        return {"ok": True, "template": conv_templates.save(payload or {})}
    except ValueError as e:
        return {"ok": False, "result": str(e)}


@app.delete("/templates/{tid}")
def templates_delete(tid: str):
    return {"ok": conv_templates.delete(tid)}


@app.get("/projects")
def projects_list():
    counts: dict = {}
    for c in conversations.list_conversations():
        if c.get("project"):
            counts[c["project"]] = counts.get(c["project"], 0) + 1
    return {"projects": [{**p, "conversations": counts.get(p["id"], 0)} for p in projects.list()],
            "current": conversations.current_project()}


@app.post("/projects")
def projects_create(payload: dict):
    p = payload or {}
    try:
        return {"ok": True, "project": projects.create(p.get("name", ""), p.get("emoji", "📁"), p.get("color", ""), p.get("instructions", ""))}
    except ValueError as e:
        return {"ok": False, "result": str(e)}


@app.post("/projects/{pid}")
def projects_update(pid: str, payload: dict):
    p = payload or {}
    r = projects.update(pid, name=p.get("name"), emoji=p.get("emoji"), color=p.get("color"), instructions=p.get("instructions"))
    return {"ok": bool(r), "project": r}


@app.delete("/projects/{pid}")
def projects_delete(pid: str):
    for c in conversations.list_conversations():
        if c.get("project") == pid:
            conversations.update_meta(c["id"], project=None)
    return {"ok": projects.delete(pid)}


@app.get("/conversations/search")
def search_conversations(q: str = ""):
    return {"results": conversations.search(q)}


@app.get("/conversations/{conv_id}/messages")
def get_conversation_messages(conv_id: str):
    return {"messages": conversations.get_messages(conv_id)}


@app.post("/conversations/{conv_id}/switch")
def switch_conversation(conv_id: str):
    ok = conversations.switch(conv_id)
    return {"switched": ok}


@app.get("/conversations/{conv_id}/export")
def export_conversation(conv_id: str, format: str = "md", reasoning: int = 0, start: int = 0, end: int = 0):
    """Exporte la conversation : md (Markdown), html (page autonome), pdf (la même page, qui ouvre l'impression
    → « Enregistrer en PDF »), docx (Word). start/end : seulement une partie des messages (numéros à partir de 1)."""
    from fastapi.responses import Response
    import html as _h
    from urllib.parse import quote
    data = conversations._load(conv_id) if _CONV_ID.match(conv_id) else None
    if not data:
        return {"error": "Conversation introuvable."}
    msgs = data.get("messages", [])
    if start or end:
        msgs = msgs[max(0, start - 1):(end or len(msgs))]
    if not reasoning:
        msgs = [{**m, "content": re.sub(r"<think>.*?</think>", "", m.get("content", ""), flags=re.S).strip()} for m in msgs]
    title = data.get("title", "Conversation")
    name = re.sub(r"[^\w\-]+", "_", title).strip("_")[:60] or "conversation"
    ascii_name = name.encode("ascii", "ignore").decode() or "conversation"
    when = time.strftime("%d/%m/%Y à %H:%M")
    fmt = format.lower()

    def disp(ext):
        return {"Content-Disposition": f"attachment; filename=\"{ascii_name}.{ext}\"; filename*=UTF-8''{quote(name)}.{ext}"}
    if fmt == "docx":
        import io
        try:
            import docx
        except ImportError:
            return JSONResponse({"error": pycomp_mod.missing_hint("No module named 'docx'").replace("COMPOSANT MANQUANT : ", ""),
                                 "component_missing": "documents"}, status_code=424)
        from docx.shared import Pt, RGBColor
        d = docx.Document()
        d.add_heading(title, 0)
        d.add_paragraph(f"Exportée de NoctysAI le {when}").italic = True
        for m in msgs:
            d.add_heading("Toi" if m["role"] == "user" else "IA", level=2)
            parts = re.split(r"```[\w+-]*\n?(.*?)```", m.get("content", ""), flags=re.S)
            for i, part in enumerate(parts):
                if not part.strip():
                    continue
                if i % 2:   # bloc de code
                    p = d.add_paragraph()
                    run = p.add_run(part.rstrip())
                    run.font.name = "Consolas"
                    run.font.size = Pt(9)
                    run.font.color.rgb = RGBColor(0x33, 0x33, 0x55)
                else:
                    for para in part.strip().split("\n\n"):
                        d.add_paragraph(re.sub(r"[*_`#]{1,3}", "", para).strip())
        buf = io.BytesIO()
        d.save(buf)
        return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document", headers=disp("docx"))
    if fmt in ("html", "pdf"):
        def body(text):
            out = []
            for i, part in enumerate(re.split(r"```[\w+-]*\n?(.*?)```", text, flags=re.S)):
                if i % 2:
                    out.append(f"<pre><code>{_h.escape(part.rstrip())}</code></pre>")
                elif part.strip():
                    esc = _h.escape(part.strip())
                    esc = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", esc)
                    esc = re.sub(r"`([^`]+)`", r"<code>\1</code>", esc)
                    out.append("".join(f"<p>{p.replace(chr(10), '<br>')}</p>" for p in esc.split("\n\n")))
            return "".join(out)
        rows = "".join(f'<section class="{"u" if m["role"] == "user" else "a"}"><h3>{"Toi" if m["role"] == "user" else "IA"}</h3>{body(m.get("content", ""))}</section>' for m in msgs)
        page = f"""<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>{_h.escape(title)}</title><style>
body{{font:15px/1.6 "Segoe UI",system-ui,sans-serif;max-width:820px;margin:40px auto;padding:0 24px;color:#1d1b26}}
h1{{font-size:26px;margin:0 0 4px}} .meta{{color:#777;margin:0 0 28px}} section{{padding:14px 18px;border-radius:12px;margin:12px 0}}
section.u{{background:#f1efff}} section.a{{background:#f7f7f9;border:1px solid #eceaf2}} h3{{margin:0 0 6px;font-size:13px;color:#6c5cff;text-transform:none}}
pre{{background:#1d1b26;color:#eee;padding:12px 14px;border-radius:8px;overflow:auto;font:12.5px/1.5 Consolas,monospace}} code{{font-family:Consolas,monospace}}
p code{{background:#ecebf3;padding:1px 5px;border-radius:4px}} @media print{{body{{margin:0}} section{{break-inside:avoid}}}}
</style></head><body><h1>{_h.escape(title)}</h1><p class="meta">Exportée de NoctysAI le {when} · {len(msgs)} messages</p>{rows}
{"<script>window.addEventListener('load',()=>setTimeout(()=>window.print(),300))</script>" if fmt == "pdf" else ""}</body></html>"""
        if fmt == "pdf":
            return Response(page, media_type="text/html; charset=utf-8")   # ouvre l'impression : « Enregistrer au format PDF »
        return Response(page, media_type="text/html; charset=utf-8", headers=disp("html"))
    lines = [f"# {title}", "", f"_Exportée le {when}_", ""]
    for m in msgs:
        lines += [f"### {'**Toi**' if m['role'] == 'user' else '**IA**'}", "", m["content"], ""]
    return Response("\n".join(lines), media_type="text/markdown; charset=utf-8", headers=disp("md"))


@app.post("/conversations/{conv_id}/meta")
def conversation_meta(conv_id: str, payload: dict):
    p = payload or {}
    ok = conversations.update_meta(conv_id, p.get("title"), p.get("pinned"), p["project"] if "project" in p else False,
                                   archived=p.get("archived"))
    return {"ok": ok}


@app.delete("/conversations/{conv_id}")
def delete_conversation(conv_id: str):
    """Met à la corbeille (restaurable 30 jours) : rien n'est perdu sur un clic malheureux."""
    return {"deleted": bool(_CONV_ID.match(conv_id)) and conversations.delete(conv_id), "trash": True}


# ---------- Chat (websocket) ----------

COMPACT_AFTER_MESSAGES = 30   # au-delà, les anciens messages sont résumés...
KEEP_RECENT_MESSAGES = 14     # ...et seuls les plus récents restent mot pour mot


async def build_history() -> list[dict]:
    """Historique envoyé au modèle : un résumé des vieux échanges + les messages récents.
    Sans ça, une longue conversation finit par dépasser num_ctx et le modèle « oublie » le début
    de façon imprévisible. Le résumé ne coûte un appel LLM que quand un nouveau bloc doit être résumé."""
    messages = conversations.get_messages()
    summary, upto = conversations.get_summary_state()
    if len(messages) - upto > COMPACT_AFTER_MESSAGES:
        new_upto = len(messages) - KEEP_RECENT_MESSAGES
        chunk = messages[upto:new_upto]
        transcript = "\n".join(f"{m['role']}: {m['content'][:1500]}" for m in chunk)
        prompt = ("Résume de façon dense ce qui suit (faits, décisions, préférences de l'utilisateur, "
                  "fichiers créés, tâches en cours), en complétant le résumé existant.\n\n"
                  f"Résumé existant :\n{summary or '(aucun)'}\n\nNouveaux échanges :\n{transcript}")
        try:
            summary = await llm.chat([{"role": "user", "content": prompt}], think=False)
            upto = new_upto
            conversations.set_summary_state(summary, upto)
        except Exception:
            pass  # si le résumé échoue, on envoie simplement les messages récents
    # Les propositions de suite (<suivi>…</suivi>) ne servent qu'à l'interface : inutile de les renvoyer au modèle
    recent = [{**m, "content": re.sub(r"<suivi>[\s\S]*?</suivi>", "", m.get("content", "")).rstrip()} if "<suivi>" in m.get("content", "") else m
              for m in messages[upto:]]
    if summary:
        return [{"role": "system", "content": f"Résumé du début de cette conversation :\n{summary}"}] + recent
    return recent


@app.websocket("/ws/chat")
async def chat_ws(websocket: WebSocket):
    phone = getattr(websocket, "phone", None)      # identifiant du téléphone : la conversation passe par son tunnel chiffré (tools/phone_link.py)
    if not phone and not _from_here(websocket):
        await websocket.close(code=4403)      # un autre appareil, ou un site web ouvert dans le navigateur de ce PC
        return
    await websocket.accept()
    autonomous_runner.subscribers.append(websocket)
    current_run: asyncio.Task | None = None

    turn = {"t0": time.time()}

    async def on_event(event_type, payload):
        if event_type == "stats" and isinstance(payload, dict):
            try:
                _log_usage(payload.get("model") or llm.resolve_model(), payload.get("tokens") or 0,
                           payload.get("tokens_per_s") or 0, payload.get("mode") or "chat", payload.get("steps") or 1,
                           time.time() - turn["t0"])
            except Exception:
                pass
        await websocket.send_json({"type": event_type, "payload": payload})

    async def handle_message(user_message: str, quality_mode: bool, mode: str | None,
                             think_level: str | None = None, plan: bool = False, team: bool = False):
        HERE.set(conversations.current_id or "")      # la réponse ira dans cette conversation, même si tu en ouvres une autre entre-temps
        history = await build_history()
        # L'utilisateur corrige la réponse précédente : on en tirera une leçon (après la réponse, pour ne pas la ralentir)
        correction = None
        if CORRECTION_RE.search(user_message or "") and _config_get("agent.learn_from_corrections", True):
            prev = [m for m in history if m.get("role") in ("user", "assistant")]
            if len(prev) >= 2 and prev[-1]["role"] == "assistant":
                correction = (f"Question :\n{prev[-2]['content'][:2500]}\n\nTa réponse :\n{prev[-1]['content'][:3500]}\n\n"
                              f"Correction de l'utilisateur :\n{user_message[:1500]}")
        try:
            if not GUEST["on"]:
                mood.event("message")
        except Exception:
            pass
        conversations.append_message("user", user_message)
        try:
            if phone:      # comptes, coffre, e-mails et réglages restent sur le PC ; le reste dépend des droits de ce téléphone
                REMOTE.set("complet" if ((mobile.get(phone) or {}).get("rights") or {}).get("remote") else "discuter")
            if team:
                final = await _team_run(user_message, history, on_event, mode, think_level)
            else:
                final = await agent.run(user_message, history, on_event, quality_mode=quality_mode, mode=mode,
                                        think_level=think_level, plan=plan)
            conversations.append_message("assistant", final)
            if correction:
                asyncio.create_task(learn_from(correction + f"\n\nTa réponse corrigée :\n{str(final)[:2000]}",
                                               "correction", user_message[:200]))
        except asyncio.CancelledError:
            conversations.append_message("assistant", "(génération arrêtée par l'utilisateur)")
            await on_event("stopped", None)
            raise
        except Exception as e:
            await on_event("final", f"Erreur : {e}")
        finally:
            await on_event("idle", None)
            if phone:
                _UI_EVENTS.append({"kind": "phone", "what": "message", "conversation": conversations.current_id})

    try:
        while True:
            raw = await websocket.receive_text()
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                payload = {"text": raw}
            if not isinstance(payload, dict):
                payload = {"text": str(payload)}

            # Le bouton Stop de l'interface coupe la génération en cours (y compris un outil en cours).
            if payload.get("type") == "stop":
                if current_run and not current_run.done():
                    current_run.cancel()
                continue

            if current_run and not current_run.done():
                await on_event("final", "Je suis encore en train de répondre — attends la fin ou clique sur Stop.")
                continue

            if phone:
                HERE.set(_phone_conv(phone))
            _touch_activity()
            challenges.interrupt()      # tu passes avant les défis : celui en cours s'arrête et reprendra après
            turn["t0"] = time.time()
            if challenges.state.get("auto") and challenges.state.get("running"):
                challenges.stop()   # l'entraînement automatique laisse la place dès que tu reviens
            text = payload.get("text", "")
            if payload.get("type") == "edit":
                # Message modifié : on coupe la conversation juste avant ce message, puis on renvoie la nouvelle version
                try:
                    idx = int(payload.get("index", -1))
                except (TypeError, ValueError):
                    idx = -1
                if idx < 0 or not text.strip() or not conversations.truncate_at_user(idx, expect=payload.get("original")):
                    await on_event("final", "Impossible de modifier ce message.")
                    await on_event("idle", None)
                    continue
            if payload.get("type") == "regenerate":
                text = conversations.pop_last_exchange()
                if not text:
                    await on_event("final", "Rien à régénérer.")
                    await on_event("idle", None)
                    continue

            current_run = asyncio.create_task(
                handle_message(text, bool(payload.get("quality_mode", False)), payload.get("mode"),
                               payload.get("think") if payload.get("think") in ("off", "fast", "basic", "long") else None,
                               bool(payload.get("plan")), bool(payload.get("team")))
            )
    except WebSocketDisconnect:
        if current_run and not current_run.done():
            current_run.cancel()
        if websocket in autonomous_runner.subscribers:
            autonomous_runner.subscribers.remove(websocket)



# ---------- Système : composants, mémoire, Mode IA (onglet Système) ----------

@app.get("/system/stats")
async def system_stats(processes: bool = True):
    data = await asyncio.to_thread(system_monitor.snapshot, processes)
    try:
        data["models_loaded"] = await llm.loaded_models() if await llm.is_reachable() else []
    except Exception:
        data["models_loaded"] = []
    return data


@app.post("/system/close")
async def system_close(payload: dict):
    return await asyncio.to_thread(system_monitor.close, str(payload.get("key", "")))


@app.post("/system/trim")
async def system_trim():
    return await asyncio.to_thread(system_monitor.trim_memory)


@app.post("/system/unload")
async def system_unload():
    n = await llm.unload_models()
    return {"result": f"{n} modèle(s) retiré(s) de la mémoire graphique." if n else "Aucun modèle n'était chargé."}


@app.post("/system/ia-mode")
async def system_ia_mode(payload: dict):
    on = bool(payload.get("on", True))
    return await asyncio.to_thread(system_monitor.ia_mode, on, payload.get("keys") or [],
                                   bool(payload.get("power", True)), bool(payload.get("trim", True)))


@app.post("/system/prefs")
def system_prefs(payload: dict):
    changes = {}
    if "auto_close" in payload:
        changes["auto_close"] = list(payload["auto_close"] or [])
    return system_monitor.save_prefs(**changes)


@app.get("/system/power")
async def system_power():
    return await asyncio.to_thread(system_monitor.power_plans)


@app.post("/system/power")
async def system_power_set(payload: dict):
    return {"result": await asyncio.to_thread(system_monitor.set_power_plan, str(payload.get("guid", "")))}


@app.get("/system/wsl")
def system_wsl():
    return system_monitor.wsl_config()


@app.post("/system/wsl")
async def system_wsl_set(payload: dict):
    try:
        gb = int(payload.get("gb") or 0)
    except ValueError:
        return {"error": "Nombre de Go invalide."}
    if gb and not 2 <= gb <= 256:
        return {"error": "Entre 2 et 256 Go."}
    return {"result": await asyncio.to_thread(system_monitor.set_wsl_memory, gb, payload.get("processors"))}


@app.post("/system/wsl/restart")
async def system_wsl_restart():
    await vm_browser.close()
    return {"result": await asyncio.to_thread(system_monitor.restart_wsl)}


def _docker_up() -> bool:
    try:
        return subprocess.run(["docker", "info"], capture_output=True, timeout=8, creationflags=NO_WINDOW).returncode == 0
    except Exception:
        return False


def _docker_images() -> set:
    try:
        r = subprocess.run(["docker", "images", "--format", "{{.Repository}}"], capture_output=True, text=True, errors="replace",
                           timeout=10, creationflags=NO_WINDOW)
        return set(r.stdout.split())
    except Exception:
        return set()


@app.get("/system/diagnostic")
async def system_diagnostic():
    first, last = [], []

    def add(lst, name, ok, detail, fix="", repair=""):
        lst.append({"name": name, "status": "ok" if ok is True else ("warn" if ok is None else "fail"),
                    "detail": detail, "fix": fix, "repair": repair})

    ollama_ok = await llm.is_reachable()
    add(first, "Ollama", ollama_ok, "en ligne" if ollama_ok else "injoignable", "Lance l'IA avec l'icône du bureau, ou démarre Ollama.", "ollama_start")
    installed = []
    if ollama_ok:
        try:
            installed = [m["name"] for m in await llm.list_models()]
        except Exception:
            pass
    main_model = llm.resolve_model("general")
    has_main = any(n == main_model or n.split(":")[0] == main_model.split(":")[0] for n in installed)
    add(first, "Modèle principal", has_main if ollama_ok else None, main_model + (" installé" if has_main else " absent"),
        "Onglet Modèles → Télécharger, ou relance Setup-NoctysAI.", "pull_main")
    emb = llm.resolve_model("embedding")
    has_emb = any(n.split(":")[0] == emb.split(":")[0] for n in installed)
    add(first, "Modèle de mémoire", has_emb if ollama_ok else None, emb, "Onglet Modèles → nomic-embed-text.", "pull_embed")
    docker = await asyncio.to_thread(_docker_up)
    add(last, "Docker", docker or None, "en marche" if docker else "arrêté ou absent",
        "Démarre Docker Desktop (sandbox et VM).", "docker_start")
    if docker:
        imgs = await asyncio.to_thread(_docker_images)
        for img, label in (("local-agent-sandbox", "Image de la sandbox"), ("local-agent-vm-desktop", "Image de la VM")):
            add(last, label, img in imgs or None, "prête" if img in imgs else "pas encore construite",
                "outils\\build_images.bat (lancé tout seul au démarrage).", "build_vm" if "VM" in label else "")
    # --- check-up v1 : réseau, voix, extensions, comptes, disque, journaux
    try:
        async with httpx.AsyncClient(timeout=4) as c:
            net = (await c.head("https://api.github.com")).status_code < 500
    except Exception:
        net = False
    add(last, "Internet", net or None, "joignable" if net else "hors ligne",
        "Sans Internet : tout le local marche (modèles, Kokoro/Piper, chambre déjà téléchargée) ; le marketplace et les voix en ligne attendent.")
    try:
        eng = {e["id"]: e for e in tts.engines()}
        ready = [e["name"] for e in eng.values() if e.get("ready")]
        add(last, "Voix", bool(ready) or None, ", ".join(ready[:4]) + ("…" if len(ready) > 4 else "") if ready else "aucun moteur prêt",
            "Studio voix : « Installer » sur Voix neuronales Edge (gratuit) ou Kokoro (hors ligne).", "tts_edge")
    except Exception:
        pass
    try:
        ms = agent.mcp.status()
        on = [m for m in ms if m.get("enabled", True)]
        bad = [m.get("name", "?") for m in on if m.get("error")]
        add(last, "Serveurs MCP", (not bad) if on else None,
            (f"{len(on)} activé(s)" + (f", en erreur : {', '.join(bad[:3])}" if bad else "")) if on else "aucun",
            "Extensions → Serveurs MCP : « Tester » sur celui en erreur (souvent une clé manquante)." if bad else "Extensions → Marketplace, ou colle un lien GitHub.")
    except Exception:
        pass
    try:
        au = await asyncio.to_thread(account_vault.audit)
        hi = sum(1 for i in (au.get("issues") or []) if i.get("level") == "haut")
        add(last, "Comptes", hi == 0, f"score {au.get('score', '?')}/100" + (f", {hi} point(s) important(s)" if hi else ""),
            "Comptes → bilan de sécurité : « Corriger avec l'IA ».")
    except Exception:
        pass
    try:
        logs = sum(f.stat().st_size for f in (ROOT / "logs").rglob("*") if f.is_file()) / 1e6
        add(last, "Journaux", logs < 500 or None, f"{logs:.0f} Mo", "Supprime les anciens fichiers du dossier logs (ils ne servent qu'au dépannage).", "logs_clean")
    except Exception:
        pass
    try:   # composants optionnels et installeur rapide
        cst = await asyncio.to_thread(py_components.state)
        miss = [i["label"] for i in cst["items"] if not i["installed"]]
        add(last, "Composants", None if miss else True, "tous installés" if not miss else f"absents : {', '.join(miss)}",
            "Facultatifs : Réglages → Composants, un clic chacun.")
        add(last, "Installeur rapide (uv)", True if cst.get("uv") else None, "prêt" if cst.get("uv") else "absent (pip sera utilisé, plus lent)",
            "S'installe tout seul au premier composant, ou ici.", "uv_install")
    except Exception:
        pass
    if IS_WINDOWS:
        try:
            desk = Path(os.environ.get("USERPROFILE", "")) / "Desktop" / "NoctysAI.lnk"
            od = Path(os.environ.get("OneDrive", "") or "_") / "Desktop" / "NoctysAI.lnk"
            od2 = Path(os.environ.get("OneDrive", "") or "_") / "Bureau" / "NoctysAI.lnk"
            has = desk.exists() or od.exists() or od2.exists()
            add(last, "Icône du bureau", has or None, "présente" if has else "absente", "Recrée l'icône NoctysAI sur le bureau.", "shortcut_fix")
            import winreg
            try:
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\NoctysAI"):
                    reg = True
            except OSError:
                reg = False
            add(last, "Inscription Windows", reg or None, "visible dans Paramètres → Applications" if reg else "absente",
                "Ajoute NoctysAI à Paramètres → Applications (avec Désinstaller).", "register_app")
        except Exception:
            pass
    checks = await asyncio.to_thread(system_monitor.diagnostic, {"first": first, "last": last})
    ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip() if (ROOT / "VERSION").exists() else ""
    for c in checks:   # réparations possibles pour les vérifications du moniteur système
        if not c.get("repair"):
            c["repair"] = {"Recherche DuckDuckGo": "pip_ddgs", "psutil (surveillance du système)": "pip_psutil",
                           "Playwright (navigateur de la VM)": "pip_playwright"}.get(c["name"], "")
    return {"checks": checks, "ok": sum(c["status"] == "ok" for c in checks), "total": len(checks), "version": ver}


# ---------- Centre de contrôle : tout allumer / éteindre au même endroit ----------

def _ollama_start():
    from tools import ollama_run
    ollama_run.start()


def _ollama_stop():
    from tools import ollama_run
    ollama_run.restarted()
    if IS_WINDOWS:
        for exe in ("ollama app.exe", "ollama.exe", "ollama_llama_server.exe", "llama-server.exe"):
            subprocess.run(["taskkill", "/IM", exe, "/F"], capture_output=True, creationflags=NO_WINDOW, timeout=30)
    else:
        subprocess.run(["pkill", "-f", "ollama"], capture_output=True, timeout=30)


def _docker_desktop(on: bool) -> str:
    if on:
        from tools import docker_launch
        r = docker_launch.start()
        return {"started": "Docker Desktop démarre (une minute environ).", "already": "Docker Desktop est déjà en train de tourner ou de démarrer.",
                "recent": "Docker Desktop démarre déjà : patiente une minute.", "missing": "Docker Desktop introuvable."}[r]
    r = subprocess.run(["docker", "desktop", "stop"], capture_output=True, timeout=60, creationflags=NO_WINDOW)
    if r.returncode != 0 and IS_WINDOWS:
        for exe in ("Docker Desktop.exe", "com.docker.backend.exe"):
            subprocess.run(["taskkill", "/IM", exe, "/F"], capture_output=True, creationflags=NO_WINDOW, timeout=30)
    return "Docker Desktop arrêté."


async def _preload_model():
    from tool_docs import ANSWER, BASE, INDEX
    if not await llm.warm(BASE + INDEX + ANSWER):
        raise RuntimeError(f"« {llm.resolve_model()} » n'a pas pu se charger.")


_PRELOAD = {"at": 0.0, "task": None}


@app.post("/models/warm")
async def models_warm(request: Request):
    """La fenêtre vient de s'afficher (app.js) : le modèle se charge d'avance. NoctysAI ouverte avec Windows, sans fenêtre, ne charge rien."""
    if not _ui_only(request) or time.time() - _PRELOAD["at"] < 600:
        return {"ok": False}
    _PRELOAD.update(at=time.time(), task=asyncio.create_task(_preload_on_open()))
    return {"ok": True}


async def _preload_on_open():
    """Ton premier message n'attend plus les 10 à 20 secondes de chargement. Jamais pendant un jeu, ni si la carte n'a pas la place, ni avec un
    modèle en ligne."""
    try:
        if not _config_get("model.preload", True) or str(llm.resolve_model()).startswith("api:") or llm.active or await asyncio.to_thread(lambda: phone_hub.pc.playing()):
            return
        if not await llm.is_reachable() or await _loaded_models_safe():
            return
        need = _adapted["model_gb"] or await _model_size_gb(llm.resolve_model())
        free = (await asyncio.to_thread(_tier_info))["free"]["vram"]
        if not need or (free is not None and free < need + 1.5):
            return
        await _preload_model()
    except Exception as e:      # noqa: BLE001 : ce n'est qu'une avance, le premier message chargera le modèle
        print(f"Préchargement du modèle : {e}")


def _running_tasks() -> list[str]:
    return [tid for tid in autonomous_runner.active if tid != "learning_mode"]


@app.get("/control")
async def control_state():
    ollama_ok = await llm.is_reachable()
    loaded = await _loaded_models_safe() if ollama_ok else []
    docker_ok, vm_on = await asyncio.gather(asyncio.to_thread(_docker_up), asyncio.to_thread(vm_control.is_running))
    mcp = agent.mcp.status()
    routines = routine_scheduler.list_routines()
    prefs = await asyncio.to_thread(system_monitor.prefs)
    return {"services": [
        {"id": "ollama", "name": "Cerveau (Ollama)", "on": ollama_ok, "group": "ia",
         "detail": "en ligne" if ollama_ok else "arrêté", "icon": "brain"},
        {"id": "model", "name": "Modèle en mémoire", "on": bool(loaded), "group": "ia", "icon": "chip",
         "detail": (", ".join(f"{m['name']} ({m['size_gb']} Go, {m['gpu_percent']} % GPU)" for m in loaded)
                    if loaded else f"{llm.resolve_model()} : se charge au premier message"),
         "disabled": not ollama_ok},
        {"id": "docker", "name": "Docker Desktop", "on": docker_ok, "group": "infra", "icon": "box",
         "detail": "en marche" if docker_ok else "arrêté"},
        {"id": "vm", "name": "Machine virtuelle", "on": vm_on, "group": "infra", "icon": "screen",
         "detail": "bureau de l'IA allumé" if vm_on else "éteinte (tout est conservé)", "disabled": not docker_ok and not vm_on},
        {"id": "learning", "name": "Apprentissage libre", "on": autonomous_runner.is_learning_active(), "group": "agents",
         "icon": "spark", "detail": "l'IA explore et apprend seule"},
        {"id": "tasks", "name": "Tâches de fond", "on": bool(_running_tasks()), "group": "agents", "icon": "tasks",
         "detail": f"{len(_running_tasks())} en cours" if _running_tasks() else "aucune en cours",
         "only_off": True},
        {"id": "routines", "name": "Routines programmées", "on": any(r.get("enabled", True) for r in routines),
         "group": "agents", "icon": "clock",
         "detail": f"{sum(1 for r in routines if r.get('enabled', True))}/{len(routines)} actives", "disabled": not routines},
        {"id": "mcp", "name": "Serveurs MCP", "on": any(m["running"] for m in mcp), "group": "ext", "icon": "plug",
         "detail": f"{sum(m['running'] for m in mcp)}/{sum(1 for m in mcp if m.get('enabled', True))} démarrés",
         "disabled": not mcp},
        {"id": "api", "name": "API locale (/v1)", "on": bool(CONFIG.get("api", {}).get("enabled", True)), "group": "ext",
         "icon": "api", "detail": "http://localhost:8787/v1"},
        {"id": "sandbox_net", "name": "Internet de la sandbox", "on": bool(CONFIG["sandbox"].get("network_enabled")),
         "group": "ext", "icon": "globe", "detail": "le code exécuté peut aller sur internet"},
        {"id": "self_rules", "name": "Auto-modification", "on": bool(CONFIG.get("autonomy", {}).get("allow_self_rules", True)),
         "group": "ext", "icon": "pen", "detail": "l'IA peut changer ses règles et réglages"},
        {"id": "self_code", "name": "Auto-modification du code", "on": bool(CONFIG.get("autonomy", {}).get("allow_self_code", True)),
         "group": "ext", "icon": "pen", "detail": "l'IA peut améliorer son propre code (vérifié, sauvegardé, annulable)"},
        {"id": "ia_mode", "name": "Mode IA", "on": bool(prefs.get("ia_mode")), "group": "pc", "icon": "bolt",
         "detail": "programmes inutiles fermés, performances maximales"},
    ]}


@app.post("/control/{service}")
async def control_toggle(service: str, payload: dict):
    on = bool(payload.get("on"))
    try:
        if service == "ollama":
            if on:
                await asyncio.to_thread(_ollama_start)
                for _ in range(40):
                    if await llm.is_reachable():
                        break
                    await asyncio.sleep(0.5)
                return {"result": "Ollama démarré." if await llm.is_reachable() else "Ollama démarre…"}
            await llm.unload_models()
            await asyncio.to_thread(_ollama_stop)
            return {"result": "Ollama arrêté : mémoire graphique libérée."}
        if service == "model":
            if not await llm.is_reachable():
                return {"result": "Ollama est arrêté : aucun modèle en mémoire."} if not on else {"error": "Démarre d'abord Ollama."}
            if on:
                await _preload_model()
                return {"result": f"{llm.resolve_model()} chargé : les réponses partent tout de suite."}
            n = await llm.unload_models()
            return {"result": f"{n} modèle(s) retiré(s) de la mémoire."}
        if service == "docker":
            if not on:
                await vm_browser.close()
            return {"result": await asyncio.to_thread(_docker_desktop, on)}
        if service == "vm":
            if not on:
                await vm_browser.close()
            return {"result": await asyncio.to_thread(vm_control.start if on else vm_control.stop)}
        if service == "learning":
            if on:
                await learning_start()
                return {"result": "Apprentissage libre lancé."}
            autonomous_runner.stop_learning_mode()
            return {"result": "Apprentissage libre arrêté."}
        if service == "tasks":
            if on:
                n = autonomous_runner.start_pending_resumes()
                return {"result": f"{n} tâche(s) reprise(s)." if n else "Aucune tâche en pause à reprendre."}
            ids = _running_tasks()
            for tid in ids:
                autonomous_runner.stop_task(tid)
            return {"result": f"{len(ids)} tâche(s) arrêtée(s)."}
        if service == "routines":
            for r in routine_scheduler.list_routines():
                routine_scheduler.toggle_routine(r["id"], on)
            return {"result": "Routines réactivées." if on else "Routines en pause."}
        if service == "mcp":
            if not on:
                await asyncio.to_thread(agent.mcp.stop_all)
                return {"result": "Serveurs MCP arrêtés."}
            started, errors = 0, []
            for name in agent.mcp.enabled_names():
                try:
                    await asyncio.to_thread(agent.mcp.get, name)
                    started += 1
                except Exception as e:
                    errors.append(str(e))
            return {"result": f"{started} serveur(s) MCP démarré(s)." + (" " + " ".join(errors) if errors else "")}
        if service in ("api", "sandbox_net", "self_rules", "self_code"):
            key = {"api": "api.enabled", "sandbox_net": "sandbox.network_enabled", "self_rules": "autonomy.allow_self_rules",
                   "self_code": "autonomy.allow_self_code"}[service]
            r = apply_settings({key: on}, "toi", "centre de contrôle")
            return {"result": "Activé." if on else "Désactivé.", **({"error": r["error"]} if r.get("error") else {})}
        if service == "ia_mode":
            return await asyncio.to_thread(system_monitor.ia_mode, on, [], True, True)
    except Exception as e:
        return {"error": f"Impossible : {e}"}
    return {"error": "Service inconnu."}


@app.post("/control/all/{action}")
async def control_all(action: str):
    """« Tout démarrer » : cerveau, modèle, Docker. « Mode veille » : arrête tout sauf le serveur."""
    report = []
    if action == "start":
        for svc in ("ollama", "model", "docker"):
            r = await control_toggle(svc, {"on": True})
            report.append(r.get("result") or r.get("error", ""))
    elif action == "sleep":
        for svc in ("learning", "tasks", "vm", "mcp", "model"):
            r = await control_toggle(svc, {"on": False})
            report.append(r.get("result") or r.get("error", ""))
    else:
        return {"error": "Action inconnue."}
    return {"result": " ".join(x for x in report if x)}


# ---------- Modèles : charger, décharger, supprimer, mesurer, catalogue ----------

# Catalogue partagé avec l'installateur (backend/model_catalog.py) : non censurés et officiels
from model_catalog import CATALOG as MODEL_CATALOG, fit as _catalog_fit, recommend as _recommend, ranked as _ranked  # noqa: E402
BEST_PYTHON = MODEL_CATALOG[0]["name"]  # repli si la machine n'est pas détectée


def _best_for(m: dict) -> str:
    return _recommend(m["vram_gb"], m["ram_gb"], uncensored=True)["name"] if m.get("vram_gb") else BEST_PYTHON
_ollama_update: dict = {"status": "idle"}


def _same_model(a: str, b: str) -> bool:
    a, b = (a or "").lower(), (b or "").lower()
    return a == b or a == f"{b}:latest" or b == f"{a}:latest"


def _machine() -> dict:
    """Mémoire graphique et RAM de ce PC, pour savoir quels modèles y tiennent."""
    g = (system_monitor.gpu() or [{}])[0]
    vram = (g.get("mem_total_mb") or 0) / 1024
    try:
        import psutil
        vm = psutil.virtual_memory()
        ram, avail = vm.total / 1024 ** 3, vm.available / 1024 ** 3
    except Exception:
        ram = avail = 0.0
    return {"gpu": (g.get("name") or "").replace("NVIDIA GeForce ", ""), "vram_gb": round(vram, 1),
            "ram_gb": round(ram, 1), "ram_free_gb": round(avail, 1)}


def _fit(size_gb: float, kind: str, m: dict) -> dict:
    """Où tiendra le modèle sur cette machine (voir model_catalog.fit)."""
    return _catalog_fit(size_gb, kind, m["vram_gb"], m["ram_gb"])


def _version_tuple(v: str) -> tuple:
    return tuple(int(x) for x in re.findall(r"\d+", v or "")[:3]) or (0,)


async def _ollama_version() -> str:
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            return (await client.get(f"{llm.base_url}/api/version")).json().get("version", "")
    except Exception:
        return ""


def _setup_plan(m: dict, installed: list[str]) -> dict:
    """Ce que « Configurer pour ma machine » va faire."""
    small_ram = m["ram_gb"] and m["ram_gb"] < 24
    main = _best_for(m)
    entry = next((c for c in MODEL_CATALOG if c["name"] == main), MODEL_CATALOG[0])
    roles = {"general": main, "coder": main, "vision": main,
             "embedding": llm.models.get("embedding") or "nomic-embed-text"}
    steps = [f"{entry['title']} ({entry['variant']}, {entry['size_gb']:g} Go) devient le modèle de tous les rôles : "
             "un seul modèle chargé, rien à recharger entre une question et du code."]
    if small_ram:
        steps.append("Contexte réglé à 32K : la mémoire de travail reste sur la carte graphique.")
        steps.append("Docker/WSL limité à 4 Go de RAM pour laisser de la place à Windows et à l'IA "
                     "(effet au prochain démarrage de Docker).")
    missing = [n for n in set(roles.values()) if not any(_same_model(n, i) for i in installed)]
    if missing:
        steps.insert(0, "Téléchargement : " + ", ".join(missing) + ".")
    return {"roles": roles, "steps": steps, "missing": missing, "small_ram": bool(small_ram)}


# ---------- Choix du modèle par usage (code, discussion, raisonnement, images, vitesse) ----------
from model_catalog import USES as MODEL_USES, best_for as _best_for_use, classify_request as _classify  # noqa: E402

_machine_cache: dict = {"at": 0, "m": None}
_installed_cache: dict = {"at": 0, "names": []}


def _machine_cached() -> dict:
    if not _machine_cache["m"] or time.time() - _machine_cache["at"] > 300:
        _machine_cache.update(at=time.time(), m=_machine())
    return _machine_cache["m"]


@app.get("/models/best")
async def models_best(use: str = "chat", uncensored: str = "", installed: bool = False):
    """Le meilleur modèle POUR CET USAGE ET CETTE MACHINE (catalogue complet, ou seulement les installés)."""
    use = use if use in MODEL_USES else "chat"
    m = await asyncio.to_thread(_machine_cached)
    names = None
    if installed:
        try:
            names = [x["name"] for x in await llm.list_models()]
        except Exception:
            names = []
    unc = None if uncensored == "" else uncensored.lower() in ("1", "true", "oui")
    ranked_list = _best_for_use(use, m["vram_gb"], m["ram_gb"], unc, names)
    pick = ranked_list[0] if ranked_list else None
    why = ""
    if pick:
        why = (f"{pick['title']} ({pick['variant']}) a la meilleure note « {MODEL_USES[use]} » qui tient sur ta machine "
               f"({m['gpu'] or 'carte graphique'} {m['vram_gb']:g} Go, {m['ram_gb']:g} Go de RAM) : {pick['fit']['text'].lower()}.")
    return {"use": use, "label": MODEL_USES[use], "pick": pick, "why": why, "ranking": ranked_list[:8], "machine": m}


# ---------- Sélection en direct selon la mémoire LIBRE (RAM + carte graphique) ----------

_UNCENSORED_RE = re.compile(r"abliterat|uncensor|dolphin|hermes|nous-|venice|lumimaid|euryale|magnum|rocinante|cydonia|"
                            r"noromaid|mythomax|stheno|wizard-vicuna|airoboros|samantha|nsfw|josiefied|huihui|lexi\b|tiger-gemma|"
                            r"big-tiger|amoral|unfiltered|unaligned|qwen.*-abl|deepseek.*-abl", re.I)


def _guess_profile(name: str, family: str, size_gb: float) -> dict:
    """Profil d'un modèle installé qui n'est pas dans le catalogue : notes devinées d'après son nom et sa taille."""
    n = (name or "").lower()
    base = max(25, min(88, 30 + size_gb * 3.2))           # plus gros = meilleur, en gros
    kind = "moe" if re.search(r"a\d+b|moe|mixtral|gpt-oss|:30b-a|35b-a|-a3b", n) else "dense"
    vision = bool(re.search(r"vl\b|vision|llava|gemma-?3|gemma-?4|qwen.*vl|minicpm-v|moondream|pixtral", n + " " + (family or "")))
    scores = {"chat": base, "code": base * 0.85, "reasoning": base * 0.85, "vision": base * 0.9 if vision else 0,
              "speed": max(20, min(98, 100 - size_gb * 4.2 + (25 if kind == "moe" else 0)))}
    if re.search(r"coder|code|devstral|starcoder|codestral|deepseek-coder", n):
        scores["code"] = min(95, base + 12); scores["chat"] = base * 0.75
    if re.search(r"r1|think|reason|qwq|o1|magistral|phi-?4", n):
        scores["reasoning"] = min(95, base + 10)
    return {"kind": kind, "vision": vision, "scores": {k: round(v, 1) for k, v in scores.items()}}


def _live_fit(size_gb: float, kind: str, gpu_room: float, ram_room: float, has_gpu: bool) -> dict:
    need = size_gb * 1e9 / 1024 ** 3 + 1.4                 # poids + mémoire de travail (contexte)
    if not has_gpu:
        if need <= ram_room:
            return {"level": "cpu", "text": "Processeur seul (pas de carte détectée) : lent", "over_gb": 0}
        return {"level": "trop", "text": f"Il manque {need - ram_room:.0f} Go de RAM libre", "over_gb": round(need - ram_room, 1)}
    if need <= gpu_room:
        return {"level": "gpu", "text": "Tient sur la carte graphique : rapide", "over_gb": 0}
    over = need - gpu_room
    if over <= ram_room:
        how = "reste fluide (mixture of experts)" if kind == "moe" else "plus lent"
        return {"level": "mixte", "text": f"{over:.1f} Go en RAM : {how}".replace(".", ","), "over_gb": round(over, 1)}
    return {"level": "trop", "text": f"Ne tient pas avec la mémoire libre actuelle (il manque {over - ram_room:.0f} Go)",
            "over_gb": round(over, 1)}


_LIVE_FACTOR = {"gpu": 1.0, "mixte": 0.72, "cpu": 0.45, "trop": 0.0}
_smart_cache = {"at": 0.0, "data": None}


async def models_smart_data(force: bool = False) -> dict:
    if not force and _smart_cache["data"] and time.time() - _smart_cache["at"] < 8:
        return _smart_cache["data"]
    try:
        async with httpx.AsyncClient(timeout=6) as client:
            tags = (await client.get(f"{llm.base_url}/api/tags")).json().get("models", [])
            ps = (await client.get(f"{llm.base_url}/api/ps")).json().get("models", [])
    except Exception:
        tags, ps = [], []
    g = (await asyncio.to_thread(system_monitor.gpu) or [{}])[0]
    vram_total = (g.get("mem_total_mb") or 0) / 1024
    vram_used = (g.get("mem_used_mb") or 0) / 1024
    try:
        import psutil
        vmem = psutil.virtual_memory()
        ram_total, ram_free = vmem.total / 1024 ** 3, vmem.available / 1024 ** 3
    except Exception:
        ram_total = ram_free = 0.0
    # La mémoire déjà prise par un modèle chargé par Ollama sera libérée s'il est remplacé : on la compte comme libre
    loaded_vram = sum((m.get("size_vram") or 0) for m in ps) / 1024 ** 3
    loaded_ram = sum(max(0, (m.get("size") or 0) - (m.get("size_vram") or 0)) for m in ps) / 1024 ** 3
    gpu_room = max(0.0, min(vram_total, vram_total - vram_used + loaded_vram) - 0.6)   # 0,6 Go gardés pour l'affichage
    ram_room = max(0.0, ram_free + loaded_ram - 2.5)                   # 2,5 Go gardés pour Windows et l'app
    has_gpu = vram_total > 0
    active = llm.models.get("general", "")
    models = []
    speeds = await asyncio.to_thread(_measured_speeds)
    for t in tags:
        name = t["name"]
        details = t.get("details") or {}
        if re.search(r"embed|bge|minilm|nomic", name, re.I):
            continue
        size = round((t.get("size") or 0) / 1e9, 1)
        cat = next((c for c in MODEL_CATALOG if _same_model(c["name"], name)), None)
        prof = ({"kind": cat["kind"], "vision": "vision" in cat.get("roles", []), "scores": cat.get("scores") or {}}
                if cat and cat.get("scores") else _guess_profile(name, details.get("family", ""), size))
        f = _live_fit(cat["size_gb"] if cat else size, prof["kind"], gpu_room, ram_room, has_gpu)
        factor = _LIVE_FACTOR.get(f["level"], 0.8)
        live = {}
        for use in MODEL_USES:
            base = prof["scores"].get(use, 0) or 0
            fac = factor if not (use == "speed" and f["level"] == "mixte") else (0.8 if prof["kind"] == "moe" else 0.5)
            live[use] = round(base * fac, 1)
        models.append({"name": name, "title": cat["title"] if cat else "", "variant": cat["variant"] if cat else "",
                       "size_gb": size, "params": details.get("parameter_size", ""), "quant": details.get("quantization_level", ""),
                       "family": details.get("family", ""), "kind": prof["kind"], "vision": prof["vision"],
                       "uncensored": bool(cat["uncensored"]) if cat else bool(_UNCENSORED_RE.search(name)),
                       "tps": round(speeds.get(name) or 0) or None,   # vitesse vraiment mesurée sur ce PC
                       "fit": f, "scores": prof["scores"], "live": live, "active": _same_model(name, active),
                       "loaded": any(_same_model(name, m.get("name", "")) for m in ps), "known": bool(cat)})
    best = {}
    for use in MODEL_USES:
        cand = [m for m in models if m["live"].get(use, 0) > 0]
        if cand:
            top = max(cand, key=lambda m: (m["live"][use], m["fit"]["level"] == "gpu"))
            best[use] = top["name"]
            top.setdefault("best_for", []).append(use)
    models.sort(key=lambda m: (-(m["live"].get("chat", 0)), m["size_gb"]))
    # Un modèle du catalogue, pas encore installé, nettement meilleur et qui tient sur la carte ?
    suggest = None
    top_chat = max((m["live"].get("chat", 0) for m in models), default=0)
    for c in sorted(MODEL_CATALOG, key=lambda c: -(c.get("scores") or {}).get("chat", 0)):
        if "embedding" in c.get("roles", []) or any(_same_model(c["name"], m["name"]) for m in models):
            continue
        f = _live_fit(c["size_gb"], c["kind"], max(0.0, vram_total - 0.6), max(0.0, ram_total - 6), has_gpu)
        sc = (c.get("scores") or {}).get("chat", 0) * _LIVE_FACTOR.get(f["level"], 0)
        if f["level"] == "gpu" and sc >= top_chat + 6:
            suggest = {"name": c["name"], "title": c["title"], "variant": c["variant"], "size_gb": c["size_gb"],
                       "uncensored": c["uncensored"], "why": f"Plus fort que tes modèles installés et tient sur ta carte ({c['size_gb']:g} Go)."}
            break
    data = {"machine": {"gpu": (g.get("name") or "").replace("NVIDIA GeForce ", ""), "vram_total": round(vram_total, 1),
                        "vram_free": round(max(0.0, vram_total - vram_used), 1), "ram_total": round(ram_total, 1),
                        "ram_free": round(ram_free, 1), "gpu_room": round(gpu_room, 1), "ram_room": round(ram_room, 1),
                        "loaded": [m.get("name") for m in ps]},
            "models": models, "best": best, "uses": MODEL_USES, "suggest": suggest, "active": active,
            "auto_pick": bool(_config_get("model.auto_pick", False))}
    _smart_cache.update(at=time.time(), data=data)
    return data


@app.get("/models/smart")
async def models_smart(refresh: bool = False):
    """Modèles installés jugés selon la mémoire LIBRE en ce moment, et le meilleur pour chaque usage."""
    return await models_smart_data(force=refresh)


async def auto_model_for(text: str, has_images: bool = False) -> str | None:
    """Choix automatique par message (réglage « model.auto_pick ») : le meilleur modèle INSTALLÉ pour l'usage
    deviné, s'il tient sur la carte graphique. Aucun appel au modèle : instantané."""
    if not _config_get("model.auto_pick", False):
        return None
    if time.time() - _installed_cache["at"] > 60:
        try:
            _installed_cache.update(at=time.time(), names=[x["name"] for x in await llm.list_models()])
        except Exception:
            return None
    use = _classify(text, has_images)
    # Selon la mémoire libre EN CE MOMENT (un jeu ouvert, Chrome gourmand… changent la donne)
    try:
        smart = await models_smart_data()
        pick = smart["best"].get(use)
        m = next((x for x in smart["models"] if x["name"] == pick), None)
        if m and m["fit"]["level"] in ("gpu", "mixte"):
            return pick
    except Exception:
        pass
    m = await asyncio.to_thread(_machine_cached)
    ranked_list = [e for e in _best_for_use(use, m["vram_gb"], m["ram_gb"], None, _installed_cache["names"])
                   if e["fit"]["level"] in ("gpu", "inconnu")]
    return ranked_list[0]["name"] if ranked_list else None


MODE_MODELS_PATH = DATA / "memory" / "mode_models.json"


def _mode_models() -> dict:
    try:
        return json.loads(MODE_MODELS_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _measured_speeds() -> dict[str, float]:
    """Vitesse réelle de chaque modèle (moyenne des 40 dernières réponses + mesures du banc d'essai), en mots-machine/s."""
    out: dict[str, list] = {}
    try:
        lines = USAGE_PATH.read_text(encoding="utf-8").splitlines()[-1500:]
        for l in lines:
            try:
                d = json.loads(l)
            except Exception:
                continue
            if d.get("tps") and d.get("model"):
                out.setdefault(d["model"], []).append(float(d["tps"]))
    except OSError:
        pass
    sp = {m: sum(v[-40:]) / len(v[-40:]) for m, v in out.items() if v}
    for m, b in _benchmarks.items():
        if b.get("tokens_per_s"):
            sp[m] = max(sp.get(m, 0), float(b["tokens_per_s"]))
    return sp


_FAST_NAME = re.compile(r"fast|rapide|flash|instant|turbo|mini|lite|small|nano|\b[1-9]b\b|instruct", re.I)
_THINK_NAME = re.compile(r"r1|think|reason|qwq|magistral|o1", re.I)


async def model_for_mode(mode: str) -> tuple[str | None, str]:
    """Modèle adapté au mode choisi sous la zone de message :
    - Rapide : le plus intelligent parmi les modèles RAPIDES qui tiennent sur la carte graphique (vitesse mesurée
      d'abord, sinon taille et nom : « fast », « instruct »…), jamais un modèle qui « réfléchit » longuement ;
    - Ultra : le plus fort qui tient (carte graphique ou carte + RAM), raisonnement compris ;
    - Auto : le modèle habituel.
    Un choix fait à la main (Modèles → Modèle par mode) passe toujours devant."""
    manual = _mode_models().get(mode or "", "")
    if manual:
        if manual.startswith("api:") and _config_get("app.offline", False):
            return None, ""
        return manual, "choisi pour ce mode"
    if mode not in ("rapide", "ultra"):
        return None, ""
    try:
        smart = await models_smart_data()
    except Exception:
        return None, ""
    speeds = _measured_speeds()
    if mode == "rapide":
        cand = [m for m in smart["models"] if m["fit"]["level"] == "gpu" and not (_THINK_NAME.search(m["name"]) and not _FAST_NAME.search(m["name"]))]
        if not cand:
            return None, ""
        def score(m):
            tps = next((v for k, v in speeds.items() if _same_model(k, m["name"])), 0)
            speed = min(100, tps * 0.8) if tps else m["live"].get("speed", 50) + (15 if _FAST_NAME.search(m["name"]) else 0)
            quality = m["live"].get("chat", 0)
            slow_penalty = 40 if tps and tps < 25 else 0
            # déjà chargé en mémoire : pas de rechargement (plusieurs secondes) avant la réponse
            return quality * 0.55 + speed * 0.45 - slow_penalty + (8 if m.get("loaded") else 0)
        best = max(cand, key=score)
        tps = next((v for k, v in speeds.items() if _same_model(k, best["name"])), 0)
        return best["name"], (f"rapide ({tps:.0f} mots-machine/s mesurés) et le plus intelligent des modèles rapides" if tps
                              else "le meilleur compromis vitesse / intelligence qui tient sur ta carte graphique")
    cand = [m for m in smart["models"] if m["fit"]["level"] in ("gpu", "mixte")]
    if not cand:
        return None, ""
    best = max(cand, key=lambda m: (max(m["live"].get("chat", 0), m["live"].get("reasoning", 0)), m["fit"]["level"] == "gpu"))
    return best["name"], "le plus fort de tes modèles qui tient en mémoire"


agent.auto_model = auto_model_for
agent.mode_model = model_for_mode
agent.web_pilot_model = (CONFIG.get("browser", {}) or {}).get("pilot_model") or None


# ---------------------------------------------------------------- chambre 3D de l'IA
room_cfg = room_brain.RoomConfig(DATA / "memory" / "room.json")
_room_model_cache = {"t": 0.0, "name": None}


async def _room_model() -> str | None:
    cfg = room_cfg.get()
    if cfg["brain"] == "regles":
        return None
    if time.time() - _room_model_cache["t"] < 120:
        return _room_model_cache["name"]
    try:
        models = await llm.list_models()
        loaded = [m["name"] for m in await llm.loaded_models()]
    except Exception:
        models, loaded = [], []
    name = room_brain.pick_model(models, loaded, cfg.get("model", ""))
    _room_model_cache.update(t=time.time(), name=name)
    return name


@app.get("/room/config")
async def room_config_get():
    cfg = room_cfg.get()
    return dict(cfg, active_model=await _room_model(), actions=room_brain.ACTIONS, spots=room_brain.SPOTS, emotions=room_brain.EMOTIONS)


@app.post("/room/config")
async def room_config_set(payload: dict):
    cfg = room_cfg.set(payload or {})
    _room_model_cache["t"] = 0
    return dict(cfg, active_model=await _room_model())


ROOM_ASSETS = DATA / "cache" / "room"
_room_dl: dict = {}


def _room_file(key: str):
    return ROOM_ASSETS / (re.sub(r"[^A-Za-z0-9_\-]", "_", key) + ".glb")


def _room_opt(key: str, cfg: dict) -> dict:
    """Une option de meuble avec sa vraie photo (miniature du site d'origine)."""
    if not key:
        return {"slug": "", "cached": False, "thumb": "", "name": "Rien", "site": "", "page": "", "author": "", "license": ""}
    src, ident = room_brain.split_key(key)
    m = (cfg.get("meta") or {}).get(key, {})
    thumb = m.get("thumb") or (f"https://cdn.polyhaven.com/asset_img/thumbs/{ident}.png?width=256&height=256" if src == "polyhaven" else "")
    if not thumb and src == "khronos":
        thumb = f"https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/{ident}/screenshot/screenshot.jpg"
    site = {"polyhaven": "Poly Haven", "sketchfab": "Sketchfab", "polypizza": "Poly Pizza", "khronos": "Khronos glTF", "mine": "Mes modèles"}.get(src, src)
    page = {"polyhaven": f"https://polyhaven.com/a/{ident}", "sketchfab": f"https://sketchfab.com/3d-models/{ident}", "polypizza": f"https://poly.pizza/m/{ident}",
            "khronos": f"https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/{ident}"}.get(src, "")
    return {"slug": key, "cached": _room_file(key).exists(), "thumb": thumb, "name": m.get("name", ""), "site": site, "page": page,
            "author": m.get("author", ""), "license": m.get("license", "") or ("CC0" if src == "polyhaven" else "")}


@app.get("/room/catalog")
async def room_catalog():
    """Les places de la chambre et les vrais meubles possibles (Poly Haven, CC0), avec ce qui est déjà sur le PC."""
    cfg = room_cfg.get()
    out = {}
    for k, v in room_brain.CATALOG.items():
        chosen = cfg["items"].get(k, v["options"][0])
        opts = list(v["options"]) + ([chosen] if chosen and chosen not in v["options"] else [])
        out[k] = {"label": v["label"], "options": [_room_opt(o, cfg) for o in opts], "chosen": chosen, "turn": cfg["turn"].get(k, 0)}
    extras = [dict(e, **_room_opt(e["slug"], cfg)) for e in cfg.get("extras", [])]
    th = lambda x: f"https://cdn.polyhaven.com/asset_img/thumbs/{x}.png?width=160&height=160"
    return {"slots": out, "extras": extras, "place": cfg.get("place") or {}, "sources": room_brain.OBJECT_SOURCES,
            "walls": cfg.get("walls", ""), "floor": cfg.get("floor", ""),
            "floor_tex": cfg.get("floor_tex", ""), "wall_tex": cfg.get("wall_tex", ""),
            "floors": [{"slug": x, "thumb": th(x)} for x in room_brain.FLOORS], "wallsTex": [{"slug": x, "thumb": th(x)} for x in room_brain.WALLS],
            "source": "Poly Haven (polyhaven.com), licence CC0"}


@app.get("/room/texture/{slug}")
async def room_texture(slug: str, res: str = "1k"):
    """Texture réelle (photo du matériau, 1k / 2k / 4k selon la qualité) du sol ou des murs : Poly Haven, CC0, gardée sur le PC."""
    if slug not in room_brain.FLOORS and slug not in room_brain.WALLS:
        return JSONResponse({"error": "Texture inconnue."}, 404)
    res = res if res in ("1k", "2k", "4k") else "1k"
    f = ROOM_ASSETS / "tex" / (f"{slug}.jpg" if res == "1k" else f"{slug}_{res}.jpg")
    if not f.exists() and res != "1k" and _config_get("app.offline", False):
        f = ROOM_ASSETS / "tex" / f"{slug}.jpg"   # hors connexion : la version déjà là
    if not f.exists():
        if _config_get("app.offline", False):
            return JSONResponse({"error": "Hors connexion."}, 503)
        try:
            async with httpx.AsyncClient(timeout=60, follow_redirects=True) as c:
                j = (await c.get(f"https://api.polyhaven.com/files/{slug}", headers={"User-Agent": "NoctysAI"})).json()
                url = ((j.get("Diffuse") or {}).get(res) or {}).get("jpg", {}).get("url") or f"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/{res}/{slug}/{slug}_diff_{res}.jpg"
                r = await c.get(url, headers={"User-Agent": "NoctysAI"})
                r.raise_for_status()
        except Exception as e:
            return JSONResponse({"error": f"Téléchargement impossible : {e}"}, 502)
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(r.content)
    return FileResponse(str(f), media_type="image/jpeg", headers={"Cache-Control": "public, max-age=31536000, immutable"})


@app.get("/room/asset/{slug}")
async def room_asset(slug: str):
    """Un meuble de la chambre (.glb) : téléchargé une fois depuis Poly Haven, puis servi depuis le PC."""
    if not room_brain.allowed_asset(slug):
        return JSONResponse({"error": "Objet inconnu."}, 404)
    src, ident = room_brain.split_key(slug)
    if src == "mine":
        return JSONResponse({"error": "Tes propres modèles restent dans le navigateur (Mes modèles)."}, 404)
    f = _room_file(slug)
    if not f.exists():
        if _config_get("app.offline", False):
            return JSONResponse({"error": "Hors connexion : meuble pas encore téléchargé."}, 503)
        if slug not in _room_dl:
            url = ""
            if src == "polypizza":
                url = ((room_cfg.get().get("meta") or {}).get(slug) or {}).get("url", "")
                host = urllib.parse.urlparse(url).hostname or ""
                if not (host == "poly.pizza" or host.endswith(".poly.pizza")):
                    return JSONResponse({"error": "Lien Poly Pizza manquant : rajoute l'objet depuis le marketplace."}, 400)
            elif src == "khronos":
                url = await market.khronos_url(ident)
            _room_dl[slug] = asyncio.ensure_future(market.download(src, ident, url))
        try:
            data, _kind = await asyncio.shield(_room_dl[slug])
        except PermissionError as e:
            _room_dl.pop(slug, None)
            return JSONResponse({"error": str(e), "needs_key": True}, 401)
        except Exception as e:
            _room_dl.pop(slug, None)
            return JSONResponse({"error": f"Téléchargement impossible : {e}"}, 502)
        _room_dl.pop(slug, None)
        ROOM_ASSETS.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(".part"); tmp.write_bytes(data); tmp.replace(f)
    return FileResponse(str(f), media_type="model/gltf-binary", headers={"Cache-Control": "public, max-age=31536000, immutable"})


@app.post("/room/think")
async def room_think(payload: dict):
    """Le petit cerveau de la chambre : prochaine activité du personnage (modèle léger, sinon règles)."""
    st = payload or {}
    name = await _room_model()
    if name:
        try:
            txt = await asyncio.wait_for(llm.chat([{"role": "user", "content": room_brain.prompt_for(st)}], model=name, think=False,
                                                  options_override={"num_predict": 140, "temperature": 0.95}), timeout=25)
            d = room_brain.parse(txt)
            if d and d["action"] != st.get("last"):
                return dict(d, source="ia", model=name)
        except Exception:
            pass
    return dict(room_brain.rules(str(st.get("last") or "")), source="regles", model="")


@app.get("/models/modes")
async def models_modes():
    """Pour l'onglet Modèles : le modèle utilisé par chaque mode (choisi à la main ou automatique) et pourquoi."""
    out = {}
    for m in ("rapide", "auto", "ultra"):
        name, why = await model_for_mode(m)
        out[m] = {"model": name or llm.models.get("general", ""), "why": why or "le modèle habituel (Général)",
                  "manual": bool(_mode_models().get(m))}
    return {"modes": out, "speeds": {k: round(v, 1) for k, v in _measured_speeds().items()}}


@app.post("/models/modes")
def models_modes_set(payload: dict):
    p = payload or {}
    mode, model = str(p.get("mode", "")), str(p.get("model", ""))
    if mode not in ("rapide", "auto", "ultra"):
        return {"error": "Mode inconnu."}
    cur = _mode_models()
    cur[mode] = model
    MODE_MODELS_PATH.parent.mkdir(parents=True, exist_ok=True)
    MODE_MODELS_PATH.write_text(json.dumps(cur, ensure_ascii=False), encoding="utf-8")
    return {"result": f"Mode {mode} : " + (model if model else "choix automatique") + "."}

# Réglages mémoire sûrs pour Ollama. GPU_OVERHEAD réserve 1 Go de la carte (Windows, navigateur, Spotify en
# utilisent déjà) : Ollama place alors juste assez de couches sur la carte au lieu de déborder et de planter
# (« EOF »). NUM_PARALLEL=1 évite de réserver la mémoire de travail 4 fois. KV en q8_0 : deux fois moins de mémoire.
OLLAMA_SAFE_ENV = {"OLLAMA_FLASH_ATTENTION": "1", "OLLAMA_KV_CACHE_TYPE": "q8_0", "OLLAMA_GPU_OVERHEAD": str(1024 ** 3),
                   "OLLAMA_NUM_PARALLEL": "1", "OLLAMA_MAX_LOADED_MODELS": "1", "OLLAMA_KEEP_ALIVE": "1h"}
_ollama_tuned = {"done": False}


# Mode compatibilité : Qwen 3.5 / 3.8 (architecture hybride) plantent chez certains (« EOF », même un 2B) avec
# Flash Attention + cache q8_0. Sans Flash Attention et avec un cache f16, ils tournent (un peu plus de mémoire).
OLLAMA_COMPAT_ENV = {"OLLAMA_FLASH_ATTENTION": "0", "OLLAMA_KV_CACHE_TYPE": "f16"}


def _ollama_persist_env(extra: dict, prudent: bool = False) -> None:
    """Applique et garde des réglages d'Ollama (setx + lancement.json, lu par l'application et le lanceur)."""
    for k, v in extra.items():
        os.environ[k] = v
        if IS_WINDOWS:
            subprocess.run(["setx", k, v], capture_output=True, timeout=30, creationflags=NO_WINDOW)
    try:
        lj = ROOT / "lancement.json"
        prefs = json.loads(lj.read_text(encoding="utf-8")) if lj.exists() else {}
        prefs["ollama_env"] = {**(prefs.get("ollama_env") or {}), **extra}
        if prudent:
            prefs["ollama_prudent"] = BOOT_VERSION      # ce PC a fait planter le moteur : l'adaptation automatique n'y touche plus
        lj.write_text(json.dumps(prefs), encoding="utf-8")
    except Exception:
        pass


def _ollama_compat_on() -> bool:
    return os.environ.get("OLLAMA_FLASH_ATTENTION") == "0"


async def _ollama_restart(msg: str) -> bool:
    await _llm_recover(msg)
    await asyncio.to_thread(_ollama_stop)
    await asyncio.sleep(2)
    await asyncio.to_thread(_ollama_start)
    for _ in range(40):
        await asyncio.sleep(1)
        if await llm.is_reachable():
            return True
    return False


async def _on_engine_crash(model_name: str, reason: str) -> bool:
    """Le modèle plante malgré l'échelle de réglages. 1re fois : mode compatibilité (sans Flash Attention, cache f16),
    gardé pour les prochains démarrages ; 2e fois : réglages mémoire sûrs. Puis on réessaie."""
    if not _ollama_compat_on():
        await asyncio.to_thread(_ollama_persist_env, {**OLLAMA_SAFE_ENV, **OLLAMA_COMPAT_ENV}, True)
        return await _ollama_restart("Le moteur plante : je relance Ollama en mode compatibilité (sans Flash Attention), 10 à 20 s…")
    if _ollama_tuned["done"]:
        return False
    _ollama_tuned["done"] = True
    if reason and "mémoire" not in reason:
        return False   # version, fichier abîmé, pilote : relancer ne changera rien
    await asyncio.to_thread(_ollama_persist_env, {k: v for k, v in OLLAMA_SAFE_ENV.items() if k not in OLLAMA_COMPAT_ENV}, True)
    return await _ollama_restart("Le modèle manque de mémoire : je relance Ollama avec des réglages plus sûrs (10 à 20 s)…")


@app.post("/ollama/compat")
async def ollama_compat(request: Request, payload: dict):
    """Bouton de la carte d'aide : active / coupe le mode compatibilité d'Ollama."""
    if not _ui_only(request):
        return _deny()
    on = bool((payload or {}).get("on", True))
    env = OLLAMA_COMPAT_ENV if on else {"OLLAMA_FLASH_ATTENTION": "1", "OLLAMA_KV_CACHE_TYPE": "q8_0"}
    await asyncio.to_thread(_ollama_persist_env, env)
    ok = await _ollama_restart("Ollama redémarre avec les nouveaux réglages…")
    return {"ok": ok, "result": ("Mode compatibilité activé : réessaie ton message." if on else "Mode normal rétabli.") if ok
            else "Ollama ne répond pas après le redémarrage."}


async def _fallback_model(crashed: str) -> str | None:
    """Le meilleur modèle installé, plus léger que celui qui plante, et qui tient entièrement sur la carte."""
    try:
        installed = await llm.list_models()
    except Exception:
        return None
    names = [x["name"] for x in installed]
    sizes = {x["name"]: float(x.get("size_gb") or 0) for x in installed}
    m = await asyncio.to_thread(_machine_cached)
    crashed_size = sizes.get(crashed) or 99
    ranked_list = [e for e in _best_for_use("chat", m["vram_gb"], m["ram_gb"], None, names)
                   if e["name"] != crashed and e["fit"]["level"] == "gpu" and e["size_gb"] < crashed_size - 1]
    if ranked_list:
        return ranked_list[0]["name"]
    # Modèles hors catalogue : le plus gros qui laisse 3 Go de marge sur la carte
    others = sorted((n for n in names if n != crashed and "embed" not in n and sizes.get(n, 0) and
                     sizes[n] < min(crashed_size - 1, m["vram_gb"] - 3)), key=lambda n: -sizes[n])
    return others[0] if others else None


llm.on_engine_crash = _on_engine_crash
llm.fallback_picker = _fallback_model


def _memory_probe() -> dict:
    """État réel de la mémoire au moment d'un plantage : RAM libre, gros consommateurs (Docker/WSL compris),
    carte graphique et programmes qui l'utilisent."""
    out: dict = {}
    try:
        import psutil
        vm = psutil.virtual_memory()
        out["ram_total_gb"] = round(vm.total / 1e9, 1)
        out["ram_free_gb"] = round(vm.available / 1e9, 1)
        procs = {}
        for p in psutil.process_iter(["name", "memory_info"]):
            try:
                name = (p.info["name"] or "?").replace(".exe", "")
                procs[name] = procs.get(name, 0) + (p.info["memory_info"].rss if p.info["memory_info"] else 0)
            except Exception:
                continue
        top = sorted(procs.items(), key=lambda kv: -kv[1])[:7]
        out["ram_top"] = [{"name": n, "gb": round(b / 1e9, 1)} for n, b in top if b > 2e8]
        out["wsl_gb"] = round(sum(b for n, b in procs.items() if n.lower().startswith("vmmem")) / 1e9, 1)
    except Exception:
        pass
    try:
        g = (system_monitor.gpu() or [{}])[0]
        if g.get("mem_total_mb"):
            out["vram_total_gb"] = round(g["mem_total_mb"] / 1024, 1)
            out["vram_used_gb"] = round((g.get("mem_used_mb") or 0) / 1024, 1)
        exe = shutil.which("nvidia-smi")
        if exe:
            r = subprocess.run([exe, "--query-compute-apps=process_name,used_memory", "--format=csv,noheader,nounits"],
                               capture_output=True, text=True, errors="replace", timeout=5, creationflags=NO_WINDOW)
            apps = []
            for line in r.stdout.strip().splitlines():
                name, _, mb = line.rpartition(",")
                if name.strip():
                    apps.append({"name": Path(name.strip()).name, "gb": round(float(mb or 0) / 1024, 1) if mb.strip().replace(".", "", 1).isdigit() else None})
            out["gpu_apps"] = apps
    except Exception:
        pass
    return out


_last_crash: dict = {}


async def _on_final_crash(model_name: str, reason: str, mem: dict):
    """Rien n'a marché : rapport complet (logs/diagnostic_modele.txt) et carte d'aide dans la conversation."""
    version = ""
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            version = (await client.get(f"{llm.base_url}/api/version")).json().get("version", "")
    except Exception:
        pass
    try:
        installed = [x["name"] for x in await llm.list_models()]
    except Exception:
        installed = []
    m = await asyncio.to_thread(_machine_cached)
    light = [e for e in _best_for_use("chat", m["vram_gb"], m["ram_gb"], None, None)
             if e["fit"]["level"] == "gpu" and e["size_gb"] <= 10 and e["name"] != model_name]
    wsl = await asyncio.to_thread(system_monitor.wsl_config) if IS_WINDOWS else {}
    tips = []
    fr = lambda n: f"{n:g}".replace(".", ",") if isinstance(n, (int, float)) else str(n)  # noqa: E731
    if mem.get("ram_free_gb") is not None and mem["ram_free_gb"] < 3:
        tips.append(f"La RAM est presque pleine ({fr(mem['ram_free_gb'])} Go libres sur {fr(mem.get('ram_total_gb', '?'))} Go)."
                    + (f" Docker/WSL en prend {fr(mem['wsl_gb'])} Go." if mem.get("wsl_gb", 0) >= 1.5 else ""))
    if mem.get("vram_total_gb") and mem.get("vram_used_gb", 0) > mem["vram_total_gb"] - 1:
        tips.append(f"La carte graphique est pleine ({fr(mem['vram_used_gb'])} / {fr(mem['vram_total_gb'])} Go).")
    _last_crash.clear()
    _last_crash.update({"at": time.time(), "model": model_name, "reason": reason, "memory": mem, "ollama": version,
                        "compat": _ollama_compat_on(),
                        "wsl": wsl, "tips": tips, "fallback_installed": [n for n in installed if n in {e["name"] for e in light}],
                        "light": [{"name": e["name"], "title": f"{e['title']} {e['variant']}", "size_gb": e["size_gb"]} for e in light[:2]]})
    try:
        report = ROOT / "logs" / "diagnostic_modele.txt"
        lines = [f"Diagnostic du plantage — {time.strftime('%Y-%m-%d %H:%M:%S')}", f"Modèle : {model_name}",
                 f"Ollama : {version or 'inconnu'}", f"Cause (journal d'Ollama) : {reason or 'non trouvée'}",
                 f"RAM : {mem.get('ram_free_gb', '?')} Go libres / {mem.get('ram_total_gb', '?')} Go",
                 f"Carte graphique : {mem.get('vram_used_gb', '?')} / {mem.get('vram_total_gb', '?')} Go utilisés",
                 "Programmes qui utilisent la carte : " + ", ".join(f"{a['name']} ({a['gb']} Go)" for a in mem.get("gpu_apps", [])),
                 "Plus gros consommateurs de RAM : " + ", ".join(f"{a['name']} {a['gb']} Go" for a in mem.get("ram_top", [])),
                 f"Limite mémoire de WSL/Docker : {wsl.get('memory') or 'aucune (jusqu’à la moitié de la RAM)'}", ""]
        log = Path(os.environ.get("LOCALAPPDATA", "")) / "Ollama" / "server.log"
        if log.is_file():
            with open(log, "rb") as f:
                f.seek(max(0, log.stat().st_size - 20000))
                lines += ["--- Fin du journal d'Ollama ---", f.read().decode("utf-8", "replace")]
        report.write_text("\n".join(lines), encoding="utf-8")
    except Exception:
        pass
    await autonomous_runner._broadcast({"type": "ui_event", "action": "model_crash", "crash": _last_crash})


llm.memory_probe = _memory_probe
llm.on_final_crash = _on_final_crash


@app.get("/models/crash-report")
def models_crash_report():
    try:
        text = (ROOT / "logs" / "diagnostic_modele.txt").read_text(encoding="utf-8")
    except OSError:
        text = ""
    return {"crash": _last_crash, "report": text[-30000:]}


def _cap_wsl_memory():
    """PC à 16 Go de RAM ou moins : sans limite, Docker/WSL peut prendre la moitié de la RAM (8 Go) et faire
    planter le modèle. On le limite à 4 Go (largement assez pour la sandbox et le bureau virtuel), une fois."""
    if not IS_WINDOWS:
        return
    try:
        import psutil
        total = psutil.virtual_memory().total / 1e9
    except Exception:
        return
    marker = DATA / "memory" / ".wsl_limite_auto"
    if total > 17.5 or marker.exists() or system_monitor.wsl_config().get("memory"):
        return
    system_monitor.set_wsl_memory(4 if total > 14 else 2)
    marker.write_text(time.strftime("%Y-%m-%d"), encoding="utf-8")


@app.get("/models/catalog")
def models_catalog():
    """Catalogue seul, construit localement (ni Ollama, ni réseau) : affiché même si le reste échoue."""
    try:
        machine = _machine()
    except Exception:
        machine = {"gpu": "", "vram_gb": 0, "ram_gb": 0, "ram_free_gb": 0}
    catalog = [{**c, "installed": False, "fit": _fit(c["size_gb"], c["kind"], machine)} for c in MODEL_CATALOG]
    return {"ollama": False, "installed": [], "loaded": [], "roles": llm.models, "active_role": llm.active_role,
            "catalog": catalog, "machine": machine, "gpu": system_monitor._gpu_cache[1] or [], "best_python": _best_for(machine),
            "pulls": pull_progress, "pull_detail": pull_detail, "benchmarks": {}, "warnings": [], "plan": None}


@app.get("/models/overview")
async def models_overview():
    ollama_ok = await llm.is_reachable()
    installed, loaded = [], []
    if ollama_ok:
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                tags = (await client.get(f"{llm.base_url}/api/tags")).json().get("models", [])
            installed = [{"name": m["name"], "size_gb": round(m.get("size", 0) / 1e9, 1),
                          "family": (m.get("details") or {}).get("family", ""),
                          "params": (m.get("details") or {}).get("parameter_size", ""),
                          "quant": (m.get("details") or {}).get("quantization_level", ""),
                          "modified": m.get("modified_at", "")} for m in tags]
        except Exception:
            pass
        loaded = await _loaded_models_safe()
    names = [m["name"] for m in installed]
    try:
        machine = await asyncio.to_thread(_machine)   # nvidia-smi : jamais sur la boucle principale
    except Exception:
        machine = {"gpu": "", "vram_gb": 0, "ram_gb": 0, "ram_free_gb": 0}
    version = await _ollama_version() if ollama_ok else ""
    sizes = {m["name"].lower(): m["size_gb"] for m in installed}
    catalog = []
    for c in MODEL_CATALOG:
        item = {**c, "installed": any(_same_model(c["name"], n) for n in names),
                "fit": _fit(c["size_gb"], c["kind"], machine)}
        if c.get("min_ollama") and version and _version_tuple(version) < _version_tuple(c["min_ollama"]):
            item["needs_ollama"] = c["min_ollama"]
        catalog.append(item)
    # Rôles qui pointent vers un modèle trop gros pour cette machine
    warnings = []
    for role, name in llm.models.items():
        known = next((c for c in MODEL_CATALOG if _same_model(c["name"], name)), None)
        size = known["size_gb"] if known else sizes.get(name.lower())
        if size and role != "embedding":
            f = _fit(size, known["kind"] if known else "dense", machine)
            if f["level"] == "trop" and not any(w["model"] == name for w in warnings):
                warnings.append({"model": name, "size_gb": size, "text": f["text"]})
    return {"ollama": ollama_ok, "installed": installed, "loaded": loaded, "roles": llm.models,
            "active_role": llm.active_role, "pulls": pull_progress, "pull_detail": pull_detail,
            "catalog": catalog, "benchmarks": _benchmarks, "gpu": system_monitor._gpu_cache[1] or [], "machine": machine,
            "ollama_version": version, "ollama_update": _ollama_update, "warnings": warnings,
            "plan": _setup_plan(machine, names), "best_python": _best_for(machine),
            "ctx_limit": llm.ctx_limit, "ctx_default": int((CONFIG["model"].get("performance") or {}).get("num_ctx") or 0)}


@app.post("/models/setup")
async def models_setup(payload: dict | None = None):
    """Configure les modèles pour cette machine : télécharge ce qui manque, puis règle les rôles."""
    payload = payload or {}
    machine = _machine()
    try:
        names = [m["name"] for m in await llm.list_models()]
    except Exception:
        return {"error": "Ollama ne répond pas : démarre-le depuis le Centre de contrôle."}
    plan = _setup_plan(machine, names)
    version = await _ollama_version()
    if version and _version_tuple(version) < _version_tuple("0.17.1"):
        return {"error": f"Ollama {version} est trop ancien pour Qwen 3.8 (0.17.1 minimum) : "
                         "clique d'abord sur « Mettre Ollama à jour »."}
    for name in plan["missing"]:
        await start_pull(name)

    async def finish():
        # Attend la fin des téléchargements, puis bascule les rôles d'un coup
        while any(pull_detail.get(n, {}).get("status") not in ("termine", "error") for n in plan["missing"]):
            await asyncio.sleep(2)
        if any(pull_detail.get(n, {}).get("status") == "error" for n in plan["missing"]):
            return
        settings = {f"model.roles.{r}": n for r, n in plan["roles"].items()}
        if plan["small_ram"]:
            settings["model.performance.num_ctx"] = 32768
        apply_settings(settings, "toi", "Configurer pour ma machine (onglet Modèles)")
        for r, n in plan["roles"].items():
            llm.set_role_model(r, n)
        try:
            await system_unload()  # libère l'ancien modèle : le nouveau se charge au prochain message
        except Exception:
            pass

    if plan["small_ram"] and payload.get("wsl", True) and IS_WINDOWS:
        try:
            cur = system_monitor.wsl_config().get("memory", "")
            if not cur or _version_tuple(cur)[0] > 4:
                system_monitor.set_wsl_memory(4)
        except Exception:
            pass
    asyncio.create_task(finish())
    if plan["missing"]:
        return {"result": "Téléchargement lancé : les rôles basculeront tout seuls à la fin.", "plan": plan}
    return {"result": "Ta machine est configurée.", "plan": plan}


@app.post("/models/ollama-update")
async def models_ollama_update():
    """Met Ollama à jour avec winget (Windows), en arrière-plan."""
    if not IS_WINDOWS or not shutil.which("winget"):
        return {"error": "Mise à jour automatique possible seulement sous Windows avec winget : "
                         "télécharge la dernière version sur ollama.com/download."}
    if _ollama_update.get("status") == "running":
        return {"result": "Mise à jour déjà en cours."}
    _ollama_update.update({"status": "running", "started": time.time(), "message": "Téléchargement…"})

    async def run():
        proc = await asyncio.create_subprocess_exec(
            "winget", "upgrade", "-e", "--id", "Ollama.Ollama", "--accept-package-agreements",
            "--accept-source-agreements", "--silent", "--disable-interactivity",
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT, creationflags=NO_WINDOW)
        out, _ = await proc.communicate()
        text = out.decode("utf-8", "replace")
        for _ in range(30):  # l'installateur redémarre Ollama ; on attend qu'il réponde
            if await llm.is_reachable():
                break
            await asyncio.sleep(1)
        version = await _ollama_version()
        ok = proc.returncode == 0 or "no available upgrade" in text.lower() or "aucune mise" in text.lower()
        _ollama_update.update({"status": "done" if ok else "error", "version": version,
                               "message": f"Ollama {version}" if ok else "Échec : " + text.strip()[-300:]})

    asyncio.create_task(run())
    return {"result": "Mise à jour d'Ollama lancée."}


_benchmarks: dict[str, dict] = {}


@app.post("/models/benchmark")
async def models_benchmark(payload: dict):
    name = (payload.get("name") or llm.resolve_model()).strip()
    body = {"model": name, "stream": False, "keep_alive": "10m", "options": {**llm._options(None, name), "num_predict": 160},
            "prompt": "Explique en un paragraphe pourquoi le ciel est bleu."}
    try:
        async with httpx.AsyncClient(timeout=600) as client:
            data = (await client.post(f"{llm.base_url}/api/generate", json=body)).json()
    except Exception as e:
        return {"error": f"Mesure impossible : {e}"}
    if data.get("error"):
        return {"error": data["error"]}
    ev, ed = data.get("eval_count", 0), data.get("eval_duration", 1) / 1e9
    pe, pd = data.get("prompt_eval_count", 0), max(data.get("prompt_eval_duration", 1) / 1e9, 1e-6)
    result = {"tokens_per_s": round(ev / ed, 1) if ed else 0, "prompt_per_s": round(pe / pd, 1),
              "load_s": round(data.get("load_duration", 0) / 1e9, 1), "time": time.time()}
    _benchmarks[name] = result
    return {"result": f"{name} : {result['tokens_per_s']} mots-machine/s", **result}


@app.post("/models/load")
async def models_load(payload: dict):
    name = (payload.get("name") or llm.resolve_model()).strip()
    try:
        async with httpx.AsyncClient(timeout=600) as client:
            await client.post(f"{llm.base_url}/api/generate", json={"model": name, "keep_alive": "1h", "options": llm._options(None, name)})
    except Exception as e:
        return {"error": f"Chargement impossible : {e}"}
    return {"result": f"{name} chargé en mémoire."}


@app.post("/models/unload")
async def models_unload(payload: dict):
    name = (payload.get("name") or "").strip()
    if not name:
        return await system_unload()
    async with httpx.AsyncClient(timeout=60) as client:
        await client.post(f"{llm.base_url}/api/generate", json={"model": name, "keep_alive": 0})
    return {"result": f"{name} retiré de la mémoire."}


@app.post("/models/delete")
async def models_delete(payload: dict):
    name = (payload.get("name") or "").strip()
    if not name:
        return {"error": "Nom manquant."}
    if name in llm.models.values():
        return {"error": "Ce modèle est utilisé par un rôle : choisis-en un autre pour ce rôle d'abord."}
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.request("DELETE", f"{llm.base_url}/api/delete", json={"model": name})
    return {"result": f"{name} supprimé."} if r.status_code == 200 else {"error": f"Suppression impossible ({r.status_code})."}


@app.post("/models/ctx-reset")
def models_ctx_reset():
    llm.ctx_limit = {}
    llm.gpu_limit = {}
    try:
        llm.ctx_path.unlink(missing_ok=True)
    except OSError:
        pass
    return {"result": "Mémoire de travail remise par défaut pour tous les modèles."}


@app.post("/models/role")
def models_role(payload: dict):
    """Change le modèle d'un rôle ET l'enregistre (contrairement à /models/assign, valable pour la session)."""
    role, name = payload.get("role", "general"), (payload.get("model_name") or "").strip()
    if role not in ("general", "coder", "vision", "embedding") or not name:
        return {"error": "Rôle ou modèle invalide."}
    r = apply_settings({f"model.roles.{role}": name}, "toi", "onglet Modèles")
    if r.get("error"):
        return r
    llm.set_role_model(role, name)
    return {"result": f"Rôle « {role} » → {name} (enregistré)."}


# ---------- Modèles par API (en ligne) ----------
from tools.api_models import ApiModels  # noqa: E402

api_models = ApiModels(DATA / "memory" / "api_modeles.json")
llm.api_models = api_models
from tools.tts import TTS
tts = TTS(DATA, api_models)
from tools.stt import STT
stt = STT()


@app.get("/stt/status")
def stt_status():
    return stt.status()


@app.post("/stt/install")
async def stt_install(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return await asyncio.get_running_loop().run_in_executor(None, stt.install)


@app.post("/stt")
async def stt_transcribe(request: Request, model: str = "", lang: str = "fr", hint: str = ""):
    data = await request.body()
    ct = request.headers.get("content-type", "")
    ext = ".ogg" if "ogg" in ct else ".mp4" if "mp4" in ct else ".wav" if "wav" in ct else ".webm"
    r = await asyncio.get_running_loop().run_in_executor(None, stt.transcribe, data, ext, model, lang, re.sub(r"[^\w '-]", "", hint)[:40])
    return JSONResponse(r, 400) if r.get("error") else r


@app.get("/tts/engines")
def tts_engines():
    return {"engines": tts.engines(), "piper_installed": tts.piper_installed()}


@app.get("/tts/voices")
async def tts_voices(engine: str = "edge", q: str = "", scope: str = "", page: int = 1):
    try:
        return {"voices": await tts.voices(engine, q, scope, page), "quota": await tts.quota(engine)}
    except ImportError:
        return JSONResponse({"error": "Moteur pas encore installé.", "voices": []}, 400)
    except Exception as e:
        return JSONResponse({"error": f"Liste des voix indisponible : {str(e)[:200]}", "voices": []}, 502)


@app.post("/tts/fish/clone")
async def tts_fish_clone(request: Request):
    """Ta propre voix : l'enregistrement (corps brut) devient une voix Fish Audio privée. En-têtes : X-Title, X-Filename."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    from urllib.parse import unquote
    data = await request.body()
    r = await tts.fish_clone(data, unquote(request.headers.get("X-Title", "") or "Ma voix"), unquote(request.headers.get("X-Filename", "") or "voix.webm"),
                             unquote(request.headers.get("X-Text", "") or ""))
    return JSONResponse(r, 400) if r.get("error") else r


@app.post("/tts/eleven/add")
async def tts_eleven_add(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    p = payload or {}
    r = await tts.eleven_add(str(p.get("owner", "")), str(p.get("voice", "")), str(p.get("name", "")))
    return JSONResponse(r, 400) if r.get("error") else r


@app.get("/tts/preview/{engine}/{voice}")
async def tts_preview(engine: str, voice: str):
    """Extrait audio d'une voix dont le lien demande la clé (Cartesia) : la clé reste ici."""
    if engine != "cartesia":
        return JSONResponse({"error": "Moteur inconnu."}, 404)
    try:
        data = await tts.cartesia_preview(voice)
    except Exception:
        data = None
    if not data:
        return JSONResponse({"error": "Pas d'extrait pour cette voix."}, 404)
    mime = "audio/wav" if data[:4] == b"RIFF" else "audio/mpeg"
    return Response(data, media_type=mime, headers={"Cache-Control": "max-age=86400"})


@app.post("/tts/install")
async def tts_install(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    body = await request.json()
    return await asyncio.get_running_loop().run_in_executor(None, tts.install, str(body.get("engine", "")))


@app.post("/tts/key")
async def tts_key(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    body = await request.json()
    eng, key = str(body.get("engine", "")), str(body.get("key", "")).strip()
    from tools.tts import ENGINES as _TTS_ENGINES
    if eng not in {e["id"] for e in _TTS_ENGINES if e.get("key")}:
        return JSONResponse({"error": "Moteur inconnu."}, 400)
    if key:
        err = await tts.test_key(eng, key)
        if err:
            return JSONResponse({"error": err}, 400)
    tts.set_key(eng, key)
    return {"ok": True}


@app.post("/tts/piper/download")
async def tts_piper_download(request: Request):
    body = await request.json()
    return await tts.piper_download(str(body.get("voice", "")))


@app.delete("/tts/piper/{voice}")
def tts_piper_delete(voice: str):
    return {"ok": tts.piper_delete(voice)}


@app.post("/tts/speak")
async def tts_speak(request: Request):
    body = await request.json()
    try:
        res = await tts.speak(str(body.get("engine", "edge")), str(body.get("text", "")), str(body.get("voice", "")),
                              body.get("opts") or {})
    except Exception as e:
        res = {"error": f"Synthèse impossible : {str(e)[:200]}"}
    return JSONResponse(res, 400) if res.get("error") else res


@app.get("/enligne")
def enligne_get():
    return {"mode": api_models.mode()}


@app.post("/enligne")
def enligne_set(payload: dict, request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return {"mode": api_models.set_mode(str(payload.get("mode", "")))}


@app.get("/apimodels")
def apimodels_list():
    return {"providers": api_models.public()}


@app.post("/apimodels/key")
def apimodels_key(payload: dict, request: Request):
    # La clé passe uniquement par l'interface (jamais par l'IA ni par l'API locale)
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return {"result": api_models.set_key(str(payload.get("provider", "")), str(payload.get("key", "")))}


@app.post("/apimodels/test")
async def apimodels_test(payload: dict):
    return await api_models.test(str(payload.get("provider", "")), str(payload.get("model", "")))


def _api_items(provider: str, names: list[str]) -> list[dict]:
    from tools.api_models import uncensored_level
    p = api_models.provider(provider) or {}
    free = set(p.get("free_models") or [])
    suffix = p.get("free_suffix")
    meta = api_models._models_meta.get(provider, {})
    out = []
    for n in names:
        m = meta.get(n, {})
        out.append({"id": n, "full": f"api:{provider}:{n}", "provider": provider, "provider_name": p.get("name", provider),
                    "free": n in free or bool(suffix and n.endswith(suffix)) or bool(m.get("free")) or
                    (p.get("free") == "oui" and provider in ("groq", "cerebras", "sambanova", "github", "gemini", "lmstudio")),
                    "ctx": m.get("ctx"), "unc": uncensored_level(n, m.get("desc", "")), "suggested": n in (p.get("models") or [])})
    return out


def _api_sort(items: list[dict], sort: str) -> list[dict]:
    keys = {"unc": lambda x: (-x["unc"], not x["free"], x["id"]),
            "free": lambda x: (not x["free"], -x["unc"], not x["suggested"], x["id"]),
            "ctx": lambda x: (-(x["ctx"] or 0), x["id"]),
            "name": lambda x: x["id"].lower(),
            "provider": lambda x: (x["provider_name"].lower(), x["id"].lower())}
    return sorted(items, key=keys.get(sort, keys["free"]))


@app.get("/apimodels/models")
async def apimodels_models(provider: str, sort: str = "free", uncensored: bool = False, free_only: bool = False):
    p = api_models.provider(provider)
    if not p:
        return {"error": "Fournisseur inconnu."}
    live = await api_models.list_remote(provider)
    items = _api_items(provider, live or p.get("models") or [])
    if uncensored:
        items = [i for i in items if i["unc"] > 0]
    if free_only:
        items = [i for i in items if i["free"]]
    return {"items": _api_sort(items, sort)[:600], "live": bool(live)}


@app.get("/apimodels/all")
async def apimodels_all(sort: str = "unc", uncensored: bool = False, free_only: bool = False, q: str = ""):
    """Tous les modèles de tous les fournisseurs connectés, triables (non censurés d'abord, gratuits, contexte…)."""
    provs = [p for p in api_models.public() if p.get("has_key") and p.get("enabled")]
    lists = await asyncio.gather(*(api_models.list_remote(p["id"]) for p in provs), return_exceptions=True)
    items = []
    for p, names in zip(provs, lists):
        if isinstance(names, Exception):
            names = []
        items += _api_items(p["id"], names or (api_models.provider(p["id"]) or {}).get("models") or [])
    if uncensored:
        items = [i for i in items if i["unc"] > 0]
    if free_only:
        items = [i for i in items if i["free"]]
    if q.strip():
        ql = q.strip().lower()
        items = [i for i in items if ql in i["id"].lower() or ql in i["provider_name"].lower()]
    counts = {"total": len(items), "unc2": sum(1 for i in items if i["unc"] == 2), "unc1": sum(1 for i in items if i["unc"] == 1),
              "free": sum(1 for i in items if i["free"])}
    return {"items": _api_sort(items, sort)[:1500], "providers": [p["name"] for p in provs], "counts": counts}


async def _store_api_key(pid: str, key: str) -> str:
    """Clé trouvée (presse-papiers ou page de la VM) : chiffrée, testée, et le fournisseur activé."""
    api_models.set_key(pid, key)
    try:
        r = await api_models.test(pid)
    except Exception as e:
        r = {"error": str(e)}
    try:
        await autonomous_runner._broadcast({"type": "ui_event", "action": "apikey_saved", "provider": pid, "ok": not r.get("error")})
    except Exception:
        pass
    return "Test de connexion : réussi, le fournisseur est prêt." if not r.get("error") else f"Test de connexion : {r['error']}"


vm_browser.on_api_key = _store_api_key


@app.post("/apimodels/paste")
async def apimodels_paste(payload: dict, request: Request):
    """Texte collé (presse-papiers) : on y repère la clé, on reconnaît le fournisseur, on l'enregistre et on la teste."""
    if not _ui_only(request):
        return {"error": "Réservé à l'interface."}
    from tools.api_models import detect_keys, mask
    text = str((payload or {}).get("text", ""))[:20000]
    provider = (payload or {}).get("provider") or None
    keys = detect_keys(text, provider)
    if not keys:
        return {"error": "Aucune clé reconnue dans ce qui a été collé. Copie la clé entière sur la page du fournisseur, puis réessaie."}
    pid, key = keys[0]
    result = await _store_api_key(pid, key)
    name = (api_models.provider(pid) or {}).get("name", pid)
    return {"ok": "réussi" in result, "provider": pid, "provider_name": name, "masked": mask(key), "result": f"{name} : clé {mask(key)} enregistrée. {result}"}


AUTOKEY_PROMPT = """Crée mon compte chez {name} (si je n'en ai pas déjà un) et récupère une clé d'API, entièrement dans ta machine virtuelle.

Compte à utiliser : celui du gestionnaire de comptes « {account} » (id {aid}). Tape l'e-mail et le mot de passe avec web_type(ref, account="{aid}", field="email" / "password") : tu ne dois jamais les voir.

Marche à suivre :
1. update_plan avec les étapes, puis web_open("{signup}").
2. Inscription (ou connexion si le compte existe déjà) avec ce compte. Accepte les conditions seulement si c'est une simple case à cocher.
3. CAPTCHA, code reçu par e-mail ou SMS, vérification d'identité : NE contourne RIEN. Appelle ask_user en me disant exactement quoi faire dans la VM (je la regarde en direct), puis continue quand je réponds.
4. Va sur la page des clés : {keys}. Crée une nouvelle clé nommée « NoctysAI ».
5. Dès que la clé est affichée : web_save_api_key(provider="{pid}") — elle est enregistrée, chiffrée et testée sans passer par toi.
6. Termine en me disant si le test de connexion a réussi, et quel modèle gratuit je peux utiliser maintenant."""


AUTOKEY_GOOGLE_PROMPT = """Crée mon compte chez {name} (si je n'en ai pas déjà un) avec « Continuer avec Google », et récupère une clé d'API, dans ta machine virtuelle.

Utilise le profil du navigateur « {profile} » : il est déjà connecté à mon compte Google ({email}). Pas de mot de passe à taper.

Marche à suivre :
1. update_plan avec les étapes, puis web_open("{signup}", profile="{profile_id}").
2. Clique « Continuer avec Google » / « Sign in with Google » (ou « Se connecter » puis Google), choisis le compte {email} et accepte seulement les autorisations de connexion de base.
3. Si Google demande une confirmation sur le téléphone, un CAPTCHA ou un code : NE contourne RIEN, appelle ask_user en me disant exactement quoi faire dans la VM, puis continue.
4. Va sur la page des clés : {keys}. Crée une nouvelle clé nommée « NoctysAI ».
5. Dès que la clé est affichée : web_save_api_key(provider="{pid}") — elle est enregistrée, chiffrée et testée sans passer par toi.
6. Termine en me disant si le test a réussi, et quel modèle gratuit je peux utiliser maintenant."""


@app.post("/apimodels/autokey")
def apimodels_autokey(payload: dict, request: Request):
    """Prépare la mission « crée mon compte et ma clé » : enregistre au besoin l'e-mail et le mot de passe dans le
    gestionnaire (chiffrés, l'IA ne les voit pas) et renvoie le message à envoyer à l'IA."""
    if not _ui_only(request):
        return {"error": "Réservé à l'interface."}
    from urllib.parse import urlparse
    p = payload or {}
    prov = api_models.provider(str(p.get("provider", "")))
    if not prov:
        return {"error": "Fournisseur inconnu."}
    hosts = set()
    for u in (prov.get("signup"), prov.get("keys"), prov.get("docs")):
        h = urlparse(u or "").hostname or ""
        if h:
            hosts.add(h)
            parts = h.split(".")
            if len(parts) > 2:
                hosts.add(".".join(parts[-2:]))
    hosts |= {"accounts.google.com", "github.com"} if p.get("allow_sso") else set()
    aid = str(p.get("account_id", "")).strip()
    if aid.startswith("profile:"):   # « Continuer avec Google » depuis un profil du navigateur déjà connecté
        bp = browser_profiles.get(aid.split(":", 1)[1])
        if not bp:
            return {"error": "Profil du navigateur introuvable."}
        g = account_vault.find(bp.get("google", "")) or {}
        return {"ok": True, "account_id": "", "message": AUTOKEY_GOOGLE_PROMPT.format(
            name=prov["name"], profile=bp["name"], profile_id=bp["id"], email=g.get("email") or g.get("username") or "mon compte Google",
            signup=prov.get("signup", ""), keys=prov.get("keys", prov.get("signup", "")), pid=prov["id"])}
    if not aid:
        email, password = str(p.get("email", "")).strip(), str(p.get("password", ""))
        if "@" not in email:
            return {"error": "Donne une adresse e-mail (ou choisis un compte du gestionnaire)."}
        msg = account_vault.save(service=prov["name"], label=f"{prov['name']} (clé API)", username=email, email=email,
                                 url=prov.get("signup", ""), password=password or None, generate=not password,
                                 domains=",".join(sorted(hosts)), tags="api", author="toi")
        m = re.search(r"id ([0-9a-f]{6,})", msg)
        if not m:
            return {"error": msg}
        aid = m.group(1)
    else:
        a = account_vault.find(aid)
        if not a:
            return {"error": "Compte introuvable."}
        doms = set(account_vault.allowed_domains(a)) | hosts
        account_vault.save(account_id=aid, domains=",".join(sorted(doms)), author="toi")
    a = account_vault.find(aid) or {}
    return {"ok": True, "account_id": aid, "message": AUTOKEY_PROMPT.format(
        name=prov["name"], account=a.get("label") or a.get("service") or aid, aid=aid, signup=prov.get("signup", ""),
        keys=prov.get("keys", prov.get("signup", "")), pid=prov["id"])}


@app.post("/apimodels/custom")
def apimodels_custom(payload: dict):
    return api_models.add_custom(str(payload.get("name", "")), str(payload.get("base_url", "")))


# ---------- Navigateur IA (browser-use) ----------
BROWSER_USE_VERSION = "1.0.8"
_bagent: dict = {"proc": None, "install": {"status": "idle", "log": []}, "installed": None, "last": None}


def _browser_use_installed() -> str:
    if _bagent["installed"] is None:
        try:
            r = subprocess.run([sys.executable, "-c", "import browser_use, importlib.metadata as m; print(m.version('browser-use'))"],
                               capture_output=True, text=True, errors="replace", timeout=60, creationflags=NO_WINDOW)
            _bagent["installed"] = r.stdout.strip() if r.returncode == 0 else ""
        except Exception:
            _bagent["installed"] = ""
    return _bagent["installed"]


def _browser_use_install():
    job = {"status": "running", "log": [f"Installation de browser-use {BROWSER_USE_VERSION} (1 à 3 minutes)…"]}
    _bagent["install"] = job
    try:
        def on(line):
            job["log"].append(line.rstrip()[-240:])
            del job["log"][:-60]
        code, _ = pycomp_mod.fast_install(Path(sys.executable), [f"browser-use=={BROWSER_USE_VERSION}"], on)
        _bagent["installed"] = None
        job["status"] = "done" if code == 0 and _browser_use_installed() else "error"
        job["log"].append("browser-use est prêt." if job["status"] == "done" else f"Échec de l'installation (code {code}).")
    except Exception as e:  # noqa: BLE001
        job["status"] = "error"
        job["log"].append(f"Erreur : {e}")


def _browser_llm() -> dict:
    """Le modèle du navigateur IA : le modèle actif (en ligne ou local, via le point d'accès compatible OpenAI d'Ollama)."""
    name = llm.resolve_model()
    if name.startswith("api:"):
        _, pid, mid = name.split(":", 2)
        p = api_models.provider(pid) or {}
        return {"model": mid, "base_url": p.get("base_url", ""), "api_key": api_models._key(pid) or "none",
                "use_vision": pid in ("gemini", "openai", "anthropic", "openrouter", "xai")}
    vision = any(r in ("vision",) for r, m in (llm.models or {}).items() if m == name)
    return {"model": name, "base_url": llm.base_url + "/v1", "api_key": "ollama", "use_vision": vision}


async def run_browser_agent(task: str, max_steps: int = 25, show_window: bool = False) -> str:
    """Outil de l'IA : une tâche de navigation en plusieurs étapes sur de vrais sites (cliquer, remplir, filtrer,
    comparer…), réalisée par browser-use dans un navigateur à part, suivie en direct dans l'interface."""
    if not await asyncio.to_thread(_browser_use_installed):
        return ("browser-use n'est pas installé. Dis à l'utilisateur : Extensions → Navigateur IA → « Installer browser-use » "
                "(ou utilise web_open / fetch_page en attendant).")
    if _bagent["proc"] and _bagent["proc"].returncode is None:
        return "Le navigateur IA est déjà en train de travailler sur une autre tâche."
    cfg = {"task": str(task)[:4000], "max_steps": max(3, min(int(max_steps or 25), 60)), "headless": not show_window,
           "user_data_dir": str(DATA / "memory" / "navigateur_ia"), **_browser_llm()}
    proc = await asyncio.create_subprocess_exec(
        sys.executable, str(ROOT / "backend" / "tools" / "browser_agent_runner.py"),
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        creationflags=NO_WINDOW, limit=8 * 1024 * 1024)
    _bagent["proc"] = proc
    proc.stdin.write((json.dumps(cfg) + "\n").encode())
    await proc.stdin.drain()
    proc.stdin.close()
    await autonomous_runner._broadcast({"type": "browser_agent", "event": "start", "task": cfg["task"][:300]})
    final, steps = None, []
    try:
        while True:
            line = await asyncio.wait_for(proc.stdout.readline(), timeout=900)
            if not line:
                break
            try:
                ev = json.loads(line)
            except ValueError:
                continue
            if ev.get("type") == "step":
                steps.append(f"{ev.get('n')}. {ev.get('goal') or ', '.join(ev.get('actions') or [])} — {ev.get('url', '')}")
            if ev.get("type") in ("done", "error"):
                final = ev
            await autonomous_runner._broadcast({"type": "browser_agent", "event": ev.get("type"), **{k: v for k, v in ev.items() if k != "type"}})
    except asyncio.TimeoutError:
        proc.kill()
        final = {"type": "error", "error": "Trop long : tâche arrêtée après 15 minutes."}
    await proc.wait()
    _bagent["proc"] = None
    _bagent["last"] = {"task": cfg["task"][:300], "steps": steps[-40:], "final": final, "at": time.time()}
    if not final:
        await autonomous_runner._broadcast({"type": "browser_agent", "event": "error", "error": "Arrêté."})
        return "Le navigateur IA s'est arrêté sans résultat (arrêté par l'utilisateur ?)."
    if final.get("type") == "error":
        return f"Le navigateur IA a échoué : {final.get('error')}"
    return (f"Résultat du navigateur IA ({final.get('steps', len(steps))} étapes) :\n{final.get('result')}\n\n"
            "Pages visitées :\n" + "\n".join(f"- {u}" for u in final.get("urls") or []) +
            "\n\nÉtapes :\n" + "\n".join(steps[-15:]))


agent.browser_agent = run_browser_agent


@app.get("/browser-agent/status")
async def browser_agent_status():
    v = await asyncio.to_thread(_browser_use_installed)
    return {"installed": bool(v), "version": v, "running": bool(_bagent["proc"] and _bagent["proc"].returncode is None),
            "install": _bagent["install"], "last": _bagent["last"], "model": _browser_llm()["model"]}


@app.post("/browser-agent/install")
async def browser_agent_install():
    if _bagent["install"].get("status") == "running":
        return {"result": "Installation déjà en cours."}
    import threading
    threading.Thread(target=_browser_use_install, daemon=True, name="browser-use").start()
    return {"result": "Installation de browser-use lancée."}


@app.post("/browser-agent/stop")
async def browser_agent_stop():
    p = _bagent["proc"]
    if p and p.returncode is None:
        p.kill()
        return {"result": "Navigateur IA arrêté."}
    return {"result": "Rien en cours."}


@app.post("/browser-agent/run")
async def browser_agent_run(payload: dict):
    """Lancer une tâche depuis l'interface (onglet Navigateur IA), sans passer par la conversation."""
    task = str(payload.get("task", "")).strip()
    if not task:
        return {"error": "Décris ce que le navigateur doit faire."}
    asyncio.create_task(run_browser_agent(task, int(payload.get("max_steps") or 25), bool(payload.get("show_window"))))
    return {"result": "C'est parti : suis le navigateur en direct."}


# ---------- Raccourcis vers les dossiers (onglet Fichiers) ----------

FOLDER_SHORTCUTS = {
    "workspace": ("Workspace de l'IA", lambda: WORKSPACE),
    "vm_shared": ("Dossier partagé avec la VM", lambda: WORKSPACE / "vm_shared"),
    "uploads": ("Fichiers envoyés", lambda: WORKSPACE / "uploads"),
    "taches": ("Résultats des tâches", lambda: WORKSPACE / "_taches"),
    "projet": ("Dossier de l'IA", lambda: ROOT),
    "logs": ("Journaux", lambda: ROOT / "logs"),
    "memoire": ("Mémoire et réglages", lambda: DATA / "memory"),
    "plugins": ("Plugins", lambda: DATA / CONFIG["plugins_dir"]),
    "donnees": ("Toutes mes données", lambda: DATA),
}


@app.get("/files/shortcuts")
def files_shortcuts():
    return [{"id": k, "label": v[0], "path": str(v[1]())} for k, v in FOLDER_SHORTCUTS.items()]


@app.post("/files/open")
def files_open(payload: dict):
    """Ouvre un dossier (ou montre un fichier) dans l'Explorateur Windows."""
    target = payload.get("id")
    if target in FOLDER_SHORTCUTS:
        path = FOLDER_SHORTCUTS[target][1]()
        path.mkdir(parents=True, exist_ok=True)
        select = False
    else:
        try:
            path = _ws_path(payload.get("path", ""))
        except Exception:
            return {"error": "Chemin invalide."}
        select = path.is_file()
    if not path.exists():
        return {"error": "Introuvable."}
    if IS_WINDOWS:
        if select:
            subprocess.Popen(["explorer", "/select,", str(path)])
        else:
            os.startfile(str(path))  # type: ignore[attr-defined]
        return {"result": "Ouvert dans l'Explorateur."}
    opener = shutil.which("xdg-open") or shutil.which("open")
    if opener:
        subprocess.Popen([opener, str(path if not select else path.parent)])
        return {"result": "Ouvert."}
    return {"result": f"Dossier : {path}"}


# ---------- Stockage : où sont rangées les données ----------

storage = StorageManager(ROOT)


@app.get("/storage")
async def storage_get():
    return await asyncio.to_thread(storage.status)


@app.get("/storage/drives")
def storage_drives():
    """Disques disponibles et leur place libre, pour proposer un emplacement d'un clic."""
    out = []
    try:
        import psutil
        for part in psutil.disk_partitions(all=False):
            if "cdrom" in part.opts or not part.fstype:
                continue
            try:
                u = psutil.disk_usage(part.mountpoint)
            except Exception:
                continue
            if u.total >= 2e9:  # pas les petits volumes système
                out.append({"path": part.mountpoint, "free": u.free, "total": u.total})
    except Exception:
        u = shutil.disk_usage(str(ROOT))
        out.append({"path": str(ROOT.anchor or "/"), "free": u.free, "total": u.total})
    return {"drives": out, "separator": "\\" if sys.platform == "win32" else "/"}


@app.post("/storage/check")
async def storage_check(payload: dict):
    return await asyncio.to_thread(storage.check_target, str((payload or {}).get("path", "")))


@app.post("/storage/move")
async def storage_move(payload: dict):
    p = payload or {}
    what = [w for w in (p.get("what") or ["data"]) if w in ("data", "models")]
    if not what:
        return {"error": "Rien à déplacer."}
    r = storage.start_move(str(p.get("path", "")), what)
    if r.get("error"):
        return r

    async def after():
        while storage.job.get("status") == "running":
            await asyncio.sleep(1)
        if storage.job.get("status") == "done":
            if "data" in what:
                # Les chemins sont lus au démarrage : on redémarre pour travailler au nouvel endroit
                await asyncio.sleep(1.5)
                self_edit.restart_server()

    asyncio.create_task(after())
    return r


@app.post("/storage/old/delete")
async def storage_old_delete(payload: dict):
    return {"result": await asyncio.to_thread(storage.delete_old, str((payload or {}).get("path", "")))}


# ---------- Thèmes personnalisés (éditeur, import JSON, GitHub) ----------

@app.get("/themes")
def themes_list():
    return {"themes": theme_store.list()}


THEME_GEN_PROMPT = """Tu es un directeur artistique. Conçois un thème d'interface pour une application de chat IA, d'après cette demande :
« {desc} »

Réponds UNIQUEMENT avec un objet JSON valide (pas de texte autour, pas de ```), de cette forme exacte :
{{"name": "Nom court et évocateur (2-3 mots, en français)",
 "tone": "dark" (toujours : l'app n'a pas de mode clair, fond sombre obligatoire),
 "bg": un de {bgs},
 "vars": {{"--bg": "#hex", "--panel": "#hex", "--panel-raised": "#hex", "--border": "#hex", "--text": "#hex", "--text-dim": "#hex",
          "--accent": "#hex", "--accent-soft": "#hex", "--fx-a": "#hex", "--fx-b": "#hex", "--fx-c": "#hex",
          "--user-bubble": "#hex", "--agent-bubble": "#hex", "--success": "#hex", "--danger": "#hex", "--info": "#hex"}},
 "options": {{"radius": 0-32, "glass": 0.4-1, "blur": 0-40, "glow": 0-1, "shadow": 0-1, "bgIntensity": 0-1, "bgSpeed": 0-3,
             "texture": "aucune"|"grain"|"lignes"|"points", "bubble": "bulles"|"plein"|"minimal", "bubbleRadius": 0-28}}}}

Règles : contraste du texte sur le fond d'au moins 7:1 (--text-dim au moins 4.5:1) ; --panel et --panel-raised proches de --bg
mais distincts ; --accent bien visible sur --bg ; --fx-a/b/c = couleurs du fond animé, assorties ; couleurs cohérentes avec l'ambiance."""


def _contrast(a: str, b: str) -> float:
    def lum(h):
        h = h.lstrip("#")[:6]
        if len(h) != 6:
            return 0.5
        rgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        rgb = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
        return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


@app.post("/themes/generate")
async def themes_generate(payload: dict):
    """Un thème complet (couleurs, fond animé, matière) conçu par l'IA d'après une description."""
    from tools.themes import BG_MODES
    desc = str((payload or {}).get("description", "")).strip()[:500]
    if len(desc) < 3:
        return {"error": "Décris l'ambiance voulue (ex. : « forêt la nuit, apaisant, vert et or »)."}
    prompt = THEME_GEN_PROMPT.format(desc=desc, bgs=", ".join(sorted(b for b in BG_MODES)))
    raw = ""
    for _ in range(2):
        try:
            raw = await llm.chat([{"role": "user", "content": prompt}], think=False)
        except Exception as e:
            return {"error": f"Le modèle n'a pas pu répondre : {e}"}
        m = re.search(r"\{[\s\S]*\}", re.sub(r"<think>[\s\S]*?</think>", "", raw or ""))
        if not m:
            continue
        try:
            data = json.loads(m.group(0))
        except Exception:
            continue
        v = data.get("vars") or {}
        # Garde-fou lisibilité : si le contraste est insuffisant, on corrige le texte
        if v.get("--bg") and v.get("--text") and _contrast(v["--bg"], v["--text"]) < 7:
            v["--text"] = "#f5f5f7" if _contrast(v["--bg"], "#f5f5f7") > _contrast(v["--bg"], "#141416") else "#141416"
        if v.get("--bg") and v.get("--text-dim") and _contrast(v["--bg"], v["--text-dim"]) < 4.5:
            v["--text-dim"] = "#a1a1aa" if _contrast(v["--bg"], "#a1a1aa") >= 4.5 else ("#52525b" if _contrast(v["--bg"], "#52525b") >= 4.5 else v["--text"])
        data["vars"] = v
        try:
            t = theme_store.save({**data, "source": f"créé par l'IA : {desc[:80]}"}, source=f"créé par l'IA : {desc[:80]}")
        except ValueError:
            continue
        return {"result": f"Thème « {t['name']} » créé.", "theme": t}
    return {"error": "Le modèle n'a pas produit de thème valide. Réessaie (ou change de modèle)."}


@app.post("/themes")
def themes_save(payload: dict):
    try:
        t = theme_store.save(payload or {}, source=(payload or {}).get("source", "éditeur"))
    except ValueError as e:
        return {"error": str(e)}
    return {"result": f"Thème « {t['name']} » enregistré.", "theme": t}


@app.delete("/themes/{theme_id}")
def themes_delete(theme_id: str):
    return {"result": "Thème supprimé." if theme_store.delete(theme_id) else "Thème introuvable."}


@app.post("/themes/github")
async def themes_github(payload: dict):
    try:
        r = await asyncio.to_thread(theme_store.install_github, str((payload or {}).get("url", "")))
    except Exception as e:
        return {"error": f"Installation impossible : {e}"}
    names = ", ".join(t["name"] for t in r["installed"])
    return {"result": f"{len(r['installed'])} thème(s) installé(s) : {names}" if r["installed"] else "Aucun thème installé.",
            "installed": r["installed"], "errors": r["errors"]}


# ---------- Ouverture de l'interface : application ou navigateur ----------

def _launch_prefs(**new) -> dict:
    """Réglages que NoctysAI.exe lit au lancement et à la fermeture (lancement.json). Ce qui est donné s'ajoute, le reste ne bouge pas."""
    f = ROOT / "lancement.json"
    try:
        prefs = json.loads(f.read_text(encoding="utf-8-sig"))
        prefs = prefs if isinstance(prefs, dict) else {}
    except (OSError, ValueError):
        prefs = {}
    if new:
        prefs.update(new)
        f.write_text(json.dumps(prefs, ensure_ascii=False), encoding="utf-8")
    return prefs


@on_start
async def _close_setting():
    """« Fermer la fenêtre arrête tout » (Réglages) et « Garder NoctysAI active » (Téléphone, Setup) sont le même choix : NoctysAI.exe le lit dans lancement.json."""
    stays, stops = _launch_prefs().get("fermer") == "arriere_plan", bool(_config_get("app.stop_on_close", True))
    if stays and stops:
        apply_settings({"app.stop_on_close": False}, "NoctysAI", "choisi à l'installation ou page Téléphone")
    elif not stays and not stops:
        _launch_prefs(fermer="arriere_plan")


@app.get("/ui/mode")
def ui_mode_get():
    mode = _launch_prefs().get("mode", "app")
    return {"mode": mode if mode in ("app", "navigateur") else "app"}


@app.post("/ui/mode")
def ui_mode_set(payload: dict):
    mode = str((payload or {}).get("mode", ""))
    if mode not in ("app", "navigateur"):
        return {"error": "Mode inconnu (app ou navigateur)."}
    _launch_prefs(mode=mode)
    return {"result": "L'IA s'ouvrira dans sa propre fenêtre." if mode == "app" else "L'IA s'ouvrira dans un onglet de ton navigateur."}


# ---------- Mises à jour (seul le code change : voir outils/mise_a_jour.py) ----------

UPDATES = ROOT / "_mises_a_jour"


@app.get("/update")
def update_info():
    def read(name, default):
        try:
            return json.loads((UPDATES / name).read_text(encoding="utf-8"))
        except Exception:
            return default
    try:
        version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    except OSError:
        version = "inconnue"
    backups = sorted(UPDATES.glob("avant-*.zip"), key=lambda f: f.stat().st_mtime, reverse=True) if UPDATES.exists() else []
    return {"version": version, "last": read("derniere.json", None), "source": read("source.json", {}),
            "backups": [{"name": b.name, "date": b.stat().st_mtime, "size": b.stat().st_size} for b in backups]}


@app.post("/update/source")
def update_source(payload: dict):
    repo = str((payload or {}).get("github", "")).strip().removeprefix("https://github.com/").strip("/")
    if repo and not re.fullmatch(r"[\w.-]+/[\w.-]+", repo):
        return {"error": "Format attendu : propriétaire/dépôt (ex. moi/agent-ia)."}
    UPDATES.mkdir(parents=True, exist_ok=True)
    (UPDATES / "source.json").write_text(json.dumps({"github": repo}), encoding="utf-8")
    return {"result": f"Mises à jour depuis github.com/{repo}." if repo else "Source GitHub retirée."}


def _update_repo() -> str:
    """Dépôt GitHub des mises à jour : celui que tu as réglé, sinon le dépôt officiel (config.yaml → update.github)."""
    try:
        repo = json.loads((UPDATES / "source.json").read_text(encoding="utf-8")).get("github") or ""
    except Exception:
        repo = ""
    return repo or str(_config_get("update.github", "") or "")


@app.post("/update/github/check")
async def update_github_check():
    repo = _update_repo()
    if not repo:
        return {"error": "Aucun dépôt GitHub réglé."}
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.get(f"https://api.github.com/repos/{repo}/releases/latest",
                                 headers={"Accept": "application/vnd.github+json"})
        if r.status_code != 200:
            return {"error": f"Pas de version publiée sur github.com/{repo} ({r.status_code})."}
        rel = r.json()
        # Le numéro daté est dans le nom du zip (NoctysAI-2027.01.22.zip) : c'est lui qu'on compare, pas le tag (« v1.1 »)
        ver = ""
        for a in rel.get("assets") or []:
            m = re.match(r"^NoctysAI-(\d{4}\.\d{2}\.\d{2})\.zip$", a.get("name", ""))
            if m:
                ver = m.group(1)
        running = BOOT_VERSION
        return {"tag": rel.get("tag_name", ""), "name": rel.get("name", ""), "date": rel.get("published_at", ""),
                "notes": (rel.get("body") or "")[:4000], "version": ver, "running": running,
                "newer": bool(ver and ver > running)}
    except Exception as e:
        return {"error": f"GitHub injoignable : {e}"}


@app.post("/update/github/install")
async def update_github_install():
    try:
        zp = await _github_zip()
    except Exception as e:
        return {"error": f"Téléchargement GitHub impossible : {e}"}
    return _fast_update(zp) if zp else {"error": "Aucun dépôt GitHub réglé."}


@app.post("/update/upload")
async def update_upload(request: Request):
    data = await request.body()
    if len(data) < 50_000 or data[:2] != b"PK":
        return {"error": "Envoie le zip de la nouvelle version (NoctysAI.zip)."}
    import zipfile, io  # noqa: E401
    try:
        names = zipfile.ZipFile(io.BytesIO(data)).namelist()
    except zipfile.BadZipFile:
        return {"error": "Zip illisible."}
    if not any(n.endswith("backend/main.py") for n in names):
        return {"error": "Ce zip ne contient pas NoctysAI."}
    UPDATES.mkdir(parents=True, exist_ok=True)
    path = UPDATES / f"recu-{time.strftime('%Y%m%d-%H%M%S')}.zip"
    path.write_bytes(data)
    return _fast_update(path)


from tools.updates import Updates, notes_between
updates = Updates(ROOT, DATA)
_UPDATE_NOTIFIED: set = set()


async def _look_for_update() -> dict | None:
    """Une nouvelle version ? D'abord dans les Téléchargements, sinon sur GitHub (toutes les 6 h ; 15 minutes après un échec)."""
    scan = lambda: asyncio.get_running_loop().run_in_executor(None, updates.scan)  # noqa: E731
    found = await scan()
    if not found and time.time() > updates.online_next:
        gh = await update_github_check()
        updates.online_next = time.time() + (900 if gh.get("error") else 6 * 3600)
        if gh.get("newer"):      # compare le numéro daté du zip, pas le nom de la publication (« v2.0 »)
            updates.online = {"version": gh["version"], "notes": gh.get("notes", ""), "source": "github", "source_label": "sur GitHub", "name": gh.get("name") or gh.get("tag", "")}
            found = await scan()
    return found


async def _updates_loop():
    """Toutes les 2 minutes."""
    await asyncio.sleep(20)
    while True:
        try:
            mode = str(_config_get("update.mode", "demander"))
            if mode != "jamais":
                found = await _look_for_update()
                if found and found["version"] not in _UPDATE_NOTIFIED and autonomous_runner.subscribers:
                    _UPDATE_NOTIFIED.add(found["version"])
                    await autonomous_runner._broadcast({"type": "update_available", "payload": dict(found, mode=mode, current=updates.current())})
        except Exception:
            pass
        await asyncio.sleep(120)


@app.get("/update/scan")
async def update_scan():
    found = await asyncio.get_running_loop().run_in_executor(None, updates.scan)
    return {"current": updates.current(), "found": found, "mode": _config_get("update.mode", "demander"), "last": updates.last()}


from tools.fast_update import FastUpdater  # noqa: E402
fast_updater = FastUpdater(ROOT)


def _restart_for_update():
    """Redémarre le serveur pour charger le nouveau code (le gardien surveille et revient en arrière si besoin)."""
    def do():
        time.sleep(1.2)   # laisse l'interface lire « Redémarrage… »
        if os.environ.get("AGENT_SUPERVISED") == "1":
            os._exit(3)
        flags = 0x00000200 | 0x08000000 if sys.platform == "win32" else 0      # NEW_PROCESS_GROUP | NO_WINDOW
        subprocess.Popen([sys.executable] + sys.argv, env=dict(os.environ, AGENT_WAIT_PORT="1"), creationflags=flags, close_fds=True)
        time.sleep(0.3)
        os._exit(0)
    threading.Thread(target=do, daemon=True).start()


def _fast_update(zip_path) -> dict:
    r = fast_updater.start(Path(zip_path), _restart_for_update)
    return {**r, "fast": True}


async def _github_zip() -> Path | None:
    """Télécharge la dernière version publiée et vérifie son empreinte SHA-256 (fichier .sha256 publié avec elle).
    Une version dont l'empreinte ne correspond pas n'est jamais installée."""
    import hashlib
    repo = _update_repo()
    if not repo:
        return None
    async with httpx.AsyncClient(timeout=60, follow_redirects=True, headers={"User-Agent": "NoctysAI"}) as client:
        r = await client.get(f"https://api.github.com/repos/{repo}/releases/latest", headers={"Accept": "application/vnd.github+json"})
        rel = r.json()
        assets = rel.get("assets", [])
        zips = [a for a in assets if a["name"].endswith(".zip")]
        if not zips:
            raise RuntimeError("cette version publiée n'a pas de zip NoctysAI")
        z = zips[0]
        sha_asset = next((a for a in assets if a["name"] in (z["name"] + ".sha256", "SHA256SUMS", "SHA256SUMS.txt")), None)
        UPDATES.mkdir(parents=True, exist_ok=True)
        dest = UPDATES / z["name"]
        h = hashlib.sha256()
        total, done = int(z.get("size") or 0), 0
        fast_updater.state.update(status="run", label=f"Téléchargement de {rel.get('tag_name', '')} depuis GitHub…", pct=0)
        async with client.stream("GET", z["browser_download_url"]) as resp:
            resp.raise_for_status()
            with open(dest, "wb") as f:
                async for chunk in resp.aiter_bytes(1 << 16):
                    f.write(chunk)
                    h.update(chunk)
                    done += len(chunk)
                    if total:
                        fast_updater.state["pct"] = int(done * 100 / total)
        if sha_asset:
            txt = (await client.get(sha_asset["browser_download_url"])).text
            expected = next((ln.split()[0].lower() for ln in txt.splitlines() if ln.strip() and (z["name"] in ln or len(txt.split()) <= 2)), "")
            if expected and expected != h.hexdigest():
                dest.unlink(missing_ok=True)
                fast_updater.state.update(status="idle")
                raise RuntimeError("empreinte SHA-256 différente de celle publiée : fichier corrompu ou modifié, non installé")
        fast_updater.state.update(status="idle", label="")
        return dest


@app.post("/update/install-found")
async def update_install_found(request: Request, payload: dict | None = None):
    f = updates.found
    if not f:
        return {"error": "Aucune nouvelle version trouvée."}
    if f.get("source") == "github":
        try:
            zp = await _github_zip()
        except Exception as e:
            return {"error": f"Téléchargement GitHub impossible : {e}"}
        if not zp:
            return {"error": "Aucun dépôt GitHub réglé."}
        return _fast_update(zp)
    return _fast_update(f["path"])


@app.get("/update/progress")
def update_progress():
    """Avancement de la mise à jour rapide (l'interface l'affiche dans le bandeau)."""
    return {**fast_updater.state, "running": BOOT_VERSION}


@app.get("/update/notes")
def update_notes(since: str = ""):
    """Nouveautés depuis une version (après une mise à jour : « voici ce qui a changé »)."""
    try:
        readme = "\n\n".join((ROOT / f).read_text(encoding="utf-8") for f in ("README.md", "NOUVEAUTES.md") if (ROOT / f).exists())
    except OSError:
        readme = ""
    return {"current": updates.current(), "notes": notes_between(readme, since or "0", updates.current())[:30000]}


@app.post("/update/rollback")
def update_rollback(payload: dict):
    name = Path(str((payload or {}).get("name", ""))).name
    path = UPDATES / name
    if not name.startswith("avant-") or not path.exists():
        return {"error": "Sauvegarde introuvable."}
    return fast_updater.rollback(path, _restart_for_update)


# ---------- Sauvegarde et restauration ----------

BACKUP_ITEMS = ["memory", "conversations", "plugins", "skills", "tasks", "config.yaml"]


@app.get("/backup")
def backup_download():
    import zipfile, io  # noqa: E401
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for item in BACKUP_ITEMS:
            base = ROOT if item == "config.yaml" else DATA
            p = base / item
            if p.is_file():
                z.write(p, item)
            elif p.is_dir():
                for f in p.rglob("*"):
                    if f.is_file() and "__pycache__" not in f.parts and f.suffix not in (".mp3", ".wav", ".onnx"):
                        z.write(f, str(f.relative_to(base)))
    path = ROOT / "logs" / f"sauvegarde-ia-{time.strftime('%Y%m%d-%H%M')}.zip"
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(buf.getvalue())
    return FileResponse(path, filename=path.name, media_type="application/zip")


@app.post("/backup/restore")
async def backup_restore(request: Request):
    import zipfile, io  # noqa: E401
    data = await request.body()
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except Exception:
        return {"error": "Ce n'est pas une sauvegarde valide (.zip)."}
    restored = 0
    for info in z.infolist():
        name = info.filename.replace("\\", "/")
        if info.is_dir() or ".." in name.split("/") or name.startswith("/"):
            continue
        if not any(name == it or name.startswith(it + "/") for it in BACKUP_ITEMS):
            continue
        dest = (ROOT if name == "config.yaml" else DATA) / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(z.read(info))
        restored += 1
    return {"result": f"{restored} fichiers restaurés. Redémarre l'IA pour tout recharger."}


# ---------- Spotify (mini-lecteur de l'interface + outil de l'IA) ----------

async def _sp(coro):
    try:
        return await coro
    except SpotifyError as e:
        return {"error": str(e)}
    except Exception as e:
        return {"error": f"Spotify injoignable : {e}"}


@app.get("/spotify/status")
def spotify_status():
    return spotify.status()


@app.get("/spotify/web-token")
async def spotify_web_token(request: Request):
    """Jeton du lecteur intégré : seulement pour la page de l'interface elle-même (jamais pour l'IA)."""
    h = {k.lower(): v for k, v in dict(request.headers).items()}
    if h.get("x-agent-ui") != "1" or h.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    try:
        return {"token": await spotify.web_token()}
    except SpotifyError as e:
        return JSONResponse({"error": str(e)}, 400)


@app.post("/spotify/web-device")
def spotify_web_device(payload: dict):
    spotify.web_device = str((payload or {}).get("device_id", ""))[:80]
    return {"result": "Lecteur intégré prêt." if spotify.web_device else "Lecteur intégré arrêté."}


@app.post("/spotify/config")
def spotify_config(payload: dict):
    try:
        return {"result": spotify.set_client_id(payload.get("client_id", "")), **spotify.status()}
    except SpotifyError as e:
        return {"error": str(e)}


@app.get("/spotify/login")
def spotify_login():
    try:
        return RedirectResponse(spotify.login_url())
    except SpotifyError as e:
        return HTMLResponse(f"<p style='font-family:sans-serif'>{e}</p>")


_SP_PAGE = """<!doctype html><meta charset="utf-8"><title>Spotify</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b0b10;color:#eee;font-family:Segoe UI,sans-serif">
<div style="text-align:center"><div style="font-size:42px">{icon}</div><h2>{title}</h2><p style="color:#999">{text}</p></div>
<script>try{{window.opener&&window.opener.postMessage('spotify-connected','*')}}catch(e){{}}setTimeout(()=>window.close(),{delay})</script>"""


@app.get("/spotify/callback")
async def spotify_callback(code: str = "", state: str = "", error: str = ""):
    if error:
        return HTMLResponse(_SP_PAGE.format(icon="✕", title="Connexion annulée", text=error, delay=4000))
    try:
        await spotify.callback(code, state)
    except Exception as e:
        return HTMLResponse(_SP_PAGE.format(icon="✕", title="Connexion impossible", text=str(e), delay=8000))
    return HTMLResponse(_SP_PAGE.format(icon="✓", title="Spotify est connecté", text="Cette fenêtre se ferme toute seule.", delay=1500))


@app.post("/spotify/logout")
def spotify_logout():
    return {"result": spotify.logout()}


@app.get("/spotify/state")
async def spotify_state():
    return await _sp(spotify.state())


@app.post("/spotify/cmd")
async def spotify_cmd(payload: dict):
    payload = dict(payload or {})
    action = payload.pop("action", "")
    r = await _sp(spotify.command(action, **payload))
    return r if isinstance(r, dict) else {"result": r}


@app.get("/spotify/devices")
async def spotify_devices():
    return await _sp(spotify.devices())


@app.get("/spotify/playlists")
async def spotify_playlists():
    return await _sp(spotify.playlists())


@app.get("/spotify/playlist/{playlist_id}")
async def spotify_playlist(playlist_id: str):
    return await _sp(spotify.playlist_tracks(playlist_id))


@app.get("/spotify/queue")
async def spotify_queue():
    return await _sp(spotify.queue_list())


@app.get("/spotify/recent")
async def spotify_recent():
    return await _sp(spotify.recent())


@app.get("/spotify/search")
async def spotify_search(q: str = ""):
    if not q.strip():
        return {"tracks": [], "playlists": [], "albums": []}
    return await _sp(spotify.search(q))


_cover_cache: dict[str, tuple[bytes, str]] = {}


@app.get("/spotify/cover")
async def spotify_cover(u: str = ""):
    """Relaie une pochette d'album Spotify (même origine que l'interface : ses couleurs deviennent lisibles
    pour teinter le lecteur). Seuls les serveurs d'images de Spotify sont acceptés."""
    from urllib.parse import urlparse
    host = (urlparse(u).hostname or "").lower()
    if urlparse(u).scheme != "https" or not (host.endswith(".scdn.co") or host.endswith(".spotifycdn.com")):
        return JSONResponse({"error": "Adresse refusée."}, status_code=400)
    if u not in _cover_cache:
        try:
            async with httpx.AsyncClient(timeout=10, follow_redirects=True) as client:
                r = await client.get(u)
            if r.status_code != 200 or len(r.content) > 3_000_000:
                return JSONResponse({"error": "Pochette introuvable."}, status_code=404)
            if len(_cover_cache) > 80:
                _cover_cache.pop(next(iter(_cover_cache)))
            _cover_cache[u] = (r.content, r.headers.get("content-type", "image/jpeg"))
        except Exception:
            return JSONResponse({"error": "Pochette injoignable."}, status_code=502)
    data, ctype = _cover_cache[u]
    return Response(content=data, media_type=ctype, headers={"Cache-Control": "public, max-age=86400"})


_lyrics_cache: dict[str, dict] = {}
_LRC_TIME = re.compile(r"\[(\d+):(\d+(?:\.\d+)?)\]")


def _parse_lrc(lrc: str) -> list[dict]:
    lines = []
    for raw in (lrc or "").splitlines():
        stamps = _LRC_TIME.findall(raw)
        text = _LRC_TIME.sub("", raw).strip()
        for m, sec in stamps:
            lines.append({"t": int((int(m) * 60 + float(sec)) * 1000), "text": text})
    lines.sort(key=lambda x: x["t"])
    return lines


def _clean_title(title: str) -> str:
    """« Song - Remastered 2011 », « Song (feat. X) », « Song - Radio Edit » → « Song » : LRCLIB indexe le titre nu."""
    t = re.sub(r"\s*[\(\[][^\)\]]*(feat|ft\.|with |remaster|version|edit|live|mono|stereo|mix|bonus|deluxe|explicit)[^\)\]]*[\)\]]",
               "", title, flags=re.I)
    t = re.sub(r"\s+-\s+.*(remaster|version|edit|live|mono|stereo|mix|bonus|deluxe|from |acoustic|instrumental).*$", "", t, flags=re.I)
    return t.strip() or title


@app.get("/spotify/lyrics")
async def spotify_lyrics(title: str = "", artist: str = "", album: str = "", duration: int = 0):
    """Paroles (synchronisées si possible) depuis LRCLIB, base libre et gratuite, sans clé.
    Plusieurs essais du plus précis au plus large (titre exact, titre nettoyé, recherche libre), puis
    on garde la version la plus proche en durée, synchronisée de préférence. Une demande par morceau."""
    title, artist = title.strip(), artist.split(",")[0].strip()
    if not title or not artist:
        return {"found": False}
    duration = int(duration or 0)
    key = f"{title}|{artist}|{duration // 2}"
    if key in _lyrics_cache:
        return _lyrics_cache[key]
    headers = {"User-Agent": "AgentIA-local/1.0 (lecteur Spotify de l'interface)"}
    clean = _clean_title(title)

    def best(results: list) -> dict | None:
        ok = [x for x in results or [] if isinstance(x, dict)
              and (not duration or not x.get("duration") or abs(x["duration"] - duration) <= 12)]
        ok.sort(key=lambda x: (not x.get("syncedLyrics"), abs((x.get("duration") or duration) - duration)))
        return ok[0] if ok else None

    record, last_error, reached = None, "", False
    attempts = []
    p = {"track_name": title, "artist_name": artist}
    if album:
        p["album_name"] = album
    if 1 <= duration <= 3600:
        p["duration"] = duration
    attempts.append(("get", p))
    if clean != title:
        attempts.append(("get", {k: v for k, v in {**p, "track_name": clean}.items() if k != "album_name"}))
    attempts.append(("search", {"track_name": clean, "artist_name": artist}))
    attempts.append(("search", {"q": f"{clean} {artist}"}))
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(12, connect=6), headers=headers, follow_redirects=True) as client:
            for kind, params in attempts:
                try:
                    r = await client.get(f"https://lrclib.net/api/{kind}", params=params)
                except httpx.TimeoutException:
                    last_error = "LRCLIB met trop de temps à répondre"
                    continue
                reached = True
                if r.status_code == 429:
                    return {"found": False, "error": "Trop de demandes de paroles : réessaie dans un instant."}
                if r.status_code != 200:
                    continue
                data = r.json()
                record = data if kind == "get" else best(data)
                if record and (record.get("syncedLyrics") or record.get("plainLyrics") or record.get("instrumental")):
                    break
                record = None
    except Exception as e:
        return {"found": False, "error": f"Paroles injoignables ({type(e).__name__}) : vérifie la connexion internet."}
    if not record and not reached:
        return {"found": False, "error": (last_error or "LRCLIB ne répond pas") + " : réessaie dans un instant."}
    if not record:
        result = {"found": False}
    elif record.get("instrumental"):
        result = {"found": True, "instrumental": True, "lines": []}
    else:
        lines = _parse_lrc(record.get("syncedLyrics") or "")
        result = {"found": True, "synced": bool(lines),
                  "lines": lines or [{"t": -1, "text": l} for l in (record.get("plainLyrics") or "").splitlines()]}
    if len(_lyrics_cache) > 200:
        _lyrics_cache.pop(next(iter(_lyrics_cache)))
    _lyrics_cache[key] = result
    return result


@app.get("/spotify/liked")
async def spotify_liked(uri: str = ""):
    r = await _sp(spotify.liked(uri))
    return r if isinstance(r, dict) else {"liked": r}



# =============================================================================== Sûreté (v1)
from tools import safety as safety_mod  # noqa: E402

backups = safety_mod.Backups(DATA, ROOT)
vault_lock = safety_mod.VaultLock(DATA / "memory" / "verrou.json")
audit_log = safety_mod.Audit(ROOT / "logs" / "activite")
agent.audit = audit_log
agent.guest = False
GUEST = {"on": False, "prev": None, "convs": []}
SAFETY_PATH = DATA / "memory" / "surete.json"


def _safety_cfg() -> dict:
    try:
        return json.loads(SAFETY_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {"idle_unload": 0, "auto_backup": True}


def _safety_save(d: dict):
    SAFETY_PATH.parent.mkdir(parents=True, exist_ok=True)
    SAFETY_PATH.write_text(json.dumps(d), encoding="utf-8")


# le coffre verrouillé bloque l'IA (secrets des comptes) et l'affichage des mots de passe
_orig_secret_for = account_vault.secret_for


def _guarded_secret_for(*a, **k):
    if vault_lock.ai_blocked():
        _ui_broadcast({"type": "ui_event", "action": "vault_locked"})
        return None, ("COFFRE VERROUILLÉ : l'utilisateur a verrouillé ses comptes. Demande-lui de le déverrouiller "
                      "(Sûreté → Coffre, ou la fenêtre qui vient de s'ouvrir), puis réessaie.")
    if GUEST["on"]:
        return None, "MODE INVITÉ : les comptes sont coupés pendant cette session."
    return _orig_secret_for(*a, **k)


account_vault.secret_for = _guarded_secret_for


def _ui_broadcast(msg: dict):
    try:
        r = getattr(agent, "autonomous_runner", None)
        if r:
            asyncio.get_event_loop().create_task(r._broadcast(msg))
    except Exception:
        pass


@app.get("/safety/status")
async def safety_status():
    cfg = _safety_cfg()
    week = await asyncio.to_thread(audit_log.query, "", "", 7, 1)
    return {"lock": vault_lock.status(), "guest": GUEST["on"], "offline": bool(_config_get("app.offline", False)),
            "idle_unload": cfg.get("idle_unload", 0), "auto_backup": cfg.get("auto_backup", True), "crypto": safety_mod.crypto_ok(),
            "backups": backups.list()[:30], "backup_dir": str(backups.dir), "audit": {"total": week["total"], "errors": week["errors"], "counts": week["counts"]},
            "last_used": getattr(llm, "last_used", 0)}


@app.post("/safety/settings")
async def safety_settings(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    cfg = _safety_cfg()
    p = payload or {}
    if "idle_unload" in p:
        cfg["idle_unload"] = max(0, min(240, int(p["idle_unload"] or 0)))
    if "auto_backup" in p:
        cfg["auto_backup"] = bool(p["auto_backup"])
    _safety_save(cfg)
    return {"ok": True, **cfg}


@app.post("/safety/backup/create")
async def safety_backup_create(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    p = payload or {}
    pw = str(p.get("passphrase") or "")
    if pw and len(pw) < 8:
        return {"error": "Phrase secrète : 8 caractères au moins."}
    if pw and not safety_mod.crypto_ok():
        return {"error": "Le module de chiffrement manque : relance Setup-NoctysAI (il l'installe), ou crée une sauvegarde pour ce PC."}
    ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip() if (ROOT / "VERSION").exists() else ""
    return await asyncio.to_thread(backups.create, False, bool(p.get("workspace")), pw, ver)


@app.get("/safety/backup/file/{name}")
async def safety_backup_file(name: str, request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    f = backups.path(name)
    if not f:
        return JSONResponse({"error": "Sauvegarde introuvable."}, 404)
    return FileResponse(str(f), media_type="application/octet-stream", filename=name)


@app.post("/safety/backup/delete")
async def safety_backup_delete(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    f = backups.path(str((payload or {}).get("name", "")))
    if not f:
        return {"error": "Sauvegarde introuvable."}
    f.unlink()
    return {"ok": True}


@app.post("/safety/backup/inspect")
async def safety_backup_inspect(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return backups.inspect(await request.body())


@app.post("/safety/backup/restore")
async def safety_backup_restore(request: Request):
    """Corps : le fichier .noctys (ou vide + en-tête X-Noctys-Name pour une sauvegarde de la liste). Phrase : en-tête X-Noctys-Pass."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    h = {k.lower(): v for k, v in dict(request.headers).items()}
    data = await request.body()
    if not data and h.get("x-noctys-name"):
        f = backups.path(h["x-noctys-name"])
        if not f:
            return {"error": "Sauvegarde introuvable."}
        data = f.read_bytes()
    pw = base64.b64decode(h.get("x-noctys-pass", "")).decode("utf-8", "replace") if h.get("x-noctys-pass") else ""
    ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip() if (ROOT / "VERSION").exists() else ""
    r = await asyncio.to_thread(backups.restore, data, pw, ver)
    if r.get("ok"):
        conversations._ensure_current()
    return r


@app.post("/safety/lock/pin")
async def safety_lock_pin(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    p = payload or {}
    return vault_lock.set_pin(str(p.get("pin", "")), str(p.get("old", "")), int(p.get("minutes", 15) or 15), bool(p.get("ai", True)))


@app.post("/safety/lock/settings")
async def safety_lock_settings(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    p = payload or {}
    return vault_lock.settings(p.get("minutes"), p.get("ai"))


@app.post("/safety/lock/unlock")
async def safety_lock_unlock(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return vault_lock.unlock(str((payload or {}).get("pin", "")))


@app.post("/safety/lock/lock")
async def safety_lock_lock(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    vault_lock.lock()
    return {"ok": True}


@app.post("/safety/guest")
async def safety_guest(request: Request, payload: dict):
    """Mode invité : nouvelle conversation à part, mémoire/comptes/profil coupés ; en sortant, tout est effacé."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    on = bool((payload or {}).get("on"))
    if on and not GUEST["on"]:
        GUEST.update(on=True, prev=conversations.current_id, convs=[])
        c = conversations.create_conversation(title="Session invité")
        GUEST["convs"].append(c["id"])
        conversations.switch(c["id"])
        agent.guest = True
        return {"ok": True, "guest": True, "conversation": c["id"]}
    if not on and GUEST["on"]:
        for cid in GUEST["convs"]:
            conversations.delete(cid)
        if GUEST["prev"]:
            conversations.switch(GUEST["prev"])
        GUEST.update(on=False, prev=None, convs=[])
        agent.guest = False
        return {"ok": True, "guest": False, "conversation": conversations.current_id}
    return {"ok": True, "guest": GUEST["on"]}


_orig_create_conv = conversations.create_conversation


def _create_conv_guest(*a, **k):
    c = _orig_create_conv(*a, **k)
    if GUEST["on"]:
        GUEST["convs"].append(c["id"])
    return c


conversations.create_conversation = _create_conv_guest


@app.get("/safety/audit")
async def safety_audit(q: str = "", cat: str = "", days: int = 30, errors: bool = False):
    errors = errors if isinstance(errors, bool) else str(errors).lower() in ("1", "true", "oui")
    return await asyncio.to_thread(audit_log.query, q, cat, max(1, min(365, int(days))), 500, errors)


@app.get("/safety/audit.csv")
async def safety_audit_csv(request: Request, q: str = "", cat: str = "", days: int = 30):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    data = await asyncio.to_thread(audit_log.csv, q=q, cat=cat, days=max(1, min(365, int(days))))
    return Response("\ufeff" + data, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": "attachment; filename=activite-noctys.csv"})


@app.post("/safety/report")
async def safety_report(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    p = payload or {}
    diag = await system_diagnostic()
    import platform
    extra = {"version": (ROOT / "VERSION").read_text(encoding="utf-8").strip() if (ROOT / "VERSION").exists() else "",
             "systeme": platform.platform(), "python": platform.python_version(),
             "modeles": [m.get("name") for m in (await llm.list_models() if await llm.is_reachable() else [])][:20],
             "activite_7j": (await asyncio.to_thread(audit_log.query, "", "", 7, 1))["counts"]}
    data = await asyncio.to_thread(safety_mod.build_report, ROOT, diag, list(p.get("checklist") or [])[:40], str(p.get("notes") or "")[:4000], extra)
    return Response(data, media_type="application/zip",
                    headers={"Content-Disposition": f"attachment; filename=rapport-noctys-{time.strftime('%Y%m%d-%H%M')}.zip"})


@app.post("/system/repair")
async def system_repair(request: Request, payload: dict):
    """Bouton « Réparer » du diagnostic : chaque réparation connue, lancée pour toi."""
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    rid = str((payload or {}).get("id", ""))
    try:
        if rid == "ollama_start":
            await asyncio.to_thread(_ollama_start)
            for _ in range(20):
                if await llm.is_reachable():
                    return {"ok": True, "result": "Ollama a démarré."}
                await asyncio.sleep(1)
            return {"ok": False, "result": "Ollama ne répond pas encore : attends quelques secondes et relance le diagnostic."}
        if rid in ("pull_main", "pull_embed"):
            name = llm.resolve_model("general" if rid == "pull_main" else "embedding")
            await start_pull(name)
            return {"ok": True, "result": f"Téléchargement de {name} lancé (onglet Modèles pour suivre)."}
        if rid == "docker_start":
            return {"ok": True, "result": await asyncio.to_thread(_docker_desktop, True)}
        if rid == "build_vm":
            vm_control.build_image()
            return {"ok": True, "result": "Construction de la VM lancée (10 à 20 minutes, onglet Machine virtuelle)."}
        if rid == "tts_edge":
            r = await asyncio.to_thread(tts.install, "edge")
            return {"ok": r.get("ok"), "result": r.get("msg")}
        if rid in ("shortcut_fix", "register_app") and IS_WINDOWS:
            script = "creer_raccourci.ps1" if rid == "shortcut_fix" else "inscription_windows.ps1"
            r = await asyncio.to_thread(subprocess.run, ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                                                         str(ROOT / "outils" / script), "-Racine", str(ROOT)],
                                        capture_output=True, text=True, errors="replace", timeout=120, creationflags=NO_WINDOW)
            return {"ok": r.returncode == 0, "result": ("Icône recréée sur le bureau et dans le menu Démarrer." if rid == "shortcut_fix"
                                                        else "NoctysAI est dans Paramètres → Applications.") if r.returncode == 0 else (r.stderr or r.stdout)[-300:]}
        if rid == "uv_install":
            uv = await asyncio.to_thread(pycomp_mod.ensure_uv, Path(sys.executable))
            return {"ok": bool(uv), "result": "Installeur rapide prêt." if uv else "Installation de uv impossible (connexion ?)."}
        if rid.startswith("pip_"):
            pkg = {"pip_ddgs": "ddgs", "pip_psutil": "psutil", "pip_playwright": "playwright"}.get(rid)
            if not pkg:
                return {"ok": False, "result": "Réparation inconnue."}
            lines = []
            code, _ = await asyncio.to_thread(pycomp_mod.fast_install, Path(sys.executable), ["--upgrade", pkg], lines.append)
            if code == 0 and pkg == "playwright" and not pycomp_mod.chromium_ready():
                pycomp_mod.start_chromium_background(Path(sys.executable), ROOT)
            return {"ok": code == 0, "result": f"{pkg} installé (redémarre NoctysAI pour l'utiliser)." if code == 0 else " | ".join(lines[-3:])[-300:]}
        if rid == "logs_clean":
            n = 0
            cutoff = time.time() - 14 * 86400
            for f in (ROOT / "logs").rglob("*"):
                if f.is_file() and f.stat().st_mtime < cutoff and "activite" not in f.parts:
                    try:
                        f.unlink(); n += 1
                    except Exception:
                        pass
            return {"ok": True, "result": f"{n} ancien(s) fichier(s) de journal supprimé(s)."}
    except Exception as e:
        return {"ok": False, "result": f"Réparation impossible : {str(e)[:200]}"}
    return {"ok": False, "result": "Réparation inconnue."}


async def _safety_loop():
    """Sauvegarde automatique quotidienne (7 gardées) et économie d'énergie (modèle déchargé après N min sans usage)."""
    await asyncio.sleep(30)
    while True:
        try:
            cfg = _safety_cfg()
            if cfg.get("auto_backup", True) and backups.due():
                ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip() if (ROOT / "VERSION").exists() else ""
                await asyncio.to_thread(backups.create, True, False, "", ver)
            idle = int(cfg.get("idle_unload", 0) or 0)
            last = getattr(llm, "last_used", 0)
            if idle and last and not llm.active and time.time() - last > idle * 60 and not getattr(llm, "_idle_unloaded", False):
                if await llm.is_reachable() and await llm.loaded_models():
                    await llm.unload_models()
                llm._idle_unloaded = True
        except Exception:
            pass
        await asyncio.sleep(60)


@on_start
async def _safety_start():
    asyncio.get_event_loop().create_task(_safety_loop())


# =============================================================================== Quotidien (v2)
from tools import daily as daily_mod  # noqa: E402

recipes = daily_mod.Recipes(DATA / "memory" / "recettes.json")
news_feed = daily_mod.Feed(DATA / "memory" / "nouvelles.json")
agent.news_feed = news_feed


@app.get("/recipes")
def recipes_list():
    return {"items": recipes.list()}


@app.post("/recipes")
async def recipes_save(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return recipes.save(payload or {})


@app.post("/recipes/{rid}/used")
def recipes_used(rid: str):
    return recipes.used(rid)


@app.delete("/recipes/{rid}")
async def recipes_delete(rid: str, request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return {"ok": recipes.delete(rid)}


@app.get("/news")
def news_list():
    return {"items": news_feed.list()}


@app.post("/news/read")
def news_read(payload: dict | None = None):
    news_feed.mark_read((payload or {}).get("id"))
    return {"ok": True}


_WEATHER = {"t": 0, "city": "", "data": None}


async def _weather(city: str):
    """Météo du jour (Open-Meteo, gratuit, sans clé), gardée 30 min. Rien hors connexion ou sans ville."""
    if not city or _config_get("app.offline", False):
        return None
    if _WEATHER["city"] == city and time.time() - _WEATHER["t"] < 1800:
        return _WEATHER["data"]
    try:
        async with httpx.AsyncClient(timeout=6) as c:
            g = (await c.get("https://geocoding-api.open-meteo.com/v1/search", params={"name": city, "count": 1, "language": "fr"})).json()
            loc = (g.get("results") or [None])[0]
            if not loc:
                return None
            w = (await c.get("https://api.open-meteo.com/v1/forecast", params={
                "latitude": loc["latitude"], "longitude": loc["longitude"], "timezone": "auto", "forecast_days": 1,
                "current": "temperature_2m,weather_code,wind_speed_10m",
                "daily": "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code"})).json()
        cur, d = w.get("current") or {}, w.get("daily") or {}
        data = {"city": loc.get("name", city), "temp": cur.get("temperature_2m"), "code": cur.get("weather_code"),
                "wind": cur.get("wind_speed_10m"), "max": (d.get("temperature_2m_max") or [None])[0],
                "min": (d.get("temperature_2m_min") or [None])[0], "rain": (d.get("precipitation_probability_max") or [None])[0],
                "label": daily_mod.weather_label(cur.get("weather_code"))}
        _WEATHER.update(t=time.time(), city=city, data=data)
        return data
    except Exception:
        return None


@app.get("/today")
async def today(since: float = 0):
    """Tout ce qui compte aujourd'hui, en un appel : météo, rappels, routines, tâches, nouvelles de l'IA, reprises."""
    since = float(since or 0) or time.time() - 16 * 3600
    prof = user_profile.get() if user_profile else {}
    rem = [r for r in reminders.list() if r.get("at", "")[:10] <= time.strftime("%Y-%m-%d", time.localtime(time.time() + 86400))][:8]
    routs = sorted([r for r in routine_scheduler.list_routines() if r.get("enabled")], key=lambda r: r.get("next_run", 0))[:6]
    try:
        tasks = await asyncio.to_thread(autonomous_runner.list_tasks)
    except Exception:
        tasks = []
    running = [t for t in (tasks or []) if t.get("status") == "running"][:5]
    act = await asyncio.to_thread(audit_log.query, "", "", 2, 2000)
    night = [r for r in act["items"] if r["t"] >= since and r["cat"] != "téléphone" and r["tool"] not in ("tool_help", "update_plan")]      # ce que TU fais depuis ton téléphone n'est pas une action de l'IA
    lines = []
    for r in night:      # « Fichier lu : notes.txt » quatre fois de suite ne fait qu'une ligne
        if lines and lines[-1]["say"] == r["say"] and lines[-1]["ok"] == r["ok"]:
            lines[-1]["n"] += 1
        else:
            lines.append({"say": r["say"], "tool": r["tool"], "t": r["t"], "ok": r["ok"], "n": 1})
    counts = {}
    for r in night:
        counts[r["cat"]] = counts.get(r["cat"], 0) + 1
    convs = [c for c in conversations.list_conversations() if c.get("title") != "Session invité"][:5]
    weather = await _weather((prof or {}).get("city", ""))
    return {"now": time.time(), "name": (prof or {}).get("call_me") or (prof or {}).get("nickname") or (prof or {}).get("name") or "",
            "weather": weather, "city": (prof or {}).get("city", ""), "reminders": rem, "routines": routs, "running": running,
            "activity": {"total": len(night), "counts": counts, "errors": sum(1 for r in night if not r["ok"]),
                         "highlights": lines[:6]},
            "news": news_feed.list()[:8], "conversations": convs, "recipes": recipes.list()[:12],
            "suggestions": daily_mod.suggestions(act["items"], routine_scheduler.list_routines(), recipes.list()),
            "memories": len(memory_store.list_all()),
            "projects": projects.list()[:8]}


@app.post("/today/capture")
async def today_capture(payload: dict):
    """Capture rapide : « rappelle-moi… » → rappel ; « chaque matin… » → routine proposée ; sinon → question à l'IA."""
    text = str((payload or {}).get("text", "")).strip()[:1000]
    if not text:
        return {"error": "Écris quelque chose."}
    kind = daily_mod.capture_kind(text)
    if kind == "reminder":
        when, what = daily_mod.split_reminder(text)
        r = reminders.add(what, when, "")
        return {"kind": "reminder", **r} if not r.get("error") else {"kind": "chat", "text": text}
    if kind == "routine":
        from routines import parse_schedule
        p = parse_schedule(text)
        if p.get("ok"):
            return {"kind": "routine", "proposal": p}
    return {"kind": "chat", "text": text}


# les tâches finies (et les routines) arrivent dans les nouvelles de l'IA
_orig_bcast = autonomous_runner._broadcast


async def _bcast_news(event: dict):
    try:
        if event.get("type") == "task_event" and event.get("event") in ("done", "error", "timeout"):
            tid = str(event.get("task_id", ""))
            body = str(event.get("payload") or "")
            routine = tid.startswith("routine_")
            title = ("Routine terminée" if routine else "Tâche terminée") if event["event"] == "done" else "Tâche interrompue"
            it = news_feed.add(title, body[:1500], "routine" if routine else ("done" if event["event"] == "done" else "alert"), tid)
            await _orig_bcast({"type": "ui_event", "action": "news", "item": it})
    except Exception:
        pass
    return await _orig_bcast(event)


autonomous_runner._broadcast = _bcast_news


# =============================================================================== Personnage (v3)
from tools import character as char_mod  # noqa: E402

mood = char_mod.Mood(DATA / "memory" / "humeur.json")
personas = char_mod.Personas(DATA / "memory" / "personnages.json")
agent.mood = mood
agent.personas = personas


@app.get("/mood")
def mood_get():
    return mood.get()


@app.post("/mood/event")
def mood_event(payload: dict):
    kind = str((payload or {}).get("kind", ""))
    if kind not in ("message", "thumbs_up", "thumbs_down", "game_win", "game_lose", "compliment", "pat", "grab", "music", "welcome_back", "away_long", "task_done", "task_failed"):
        return {"error": "Événement inconnu."}
    return mood.event(kind)


@app.get("/personas")
def personas_list():
    return personas.list()


@app.post("/personas")
async def personas_save(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return personas.save(payload or {})


@app.post("/personas/active")
async def personas_active(request: Request, payload: dict):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    r = personas.set_active(str((payload or {}).get("id", "")))
    try:
        emotions.set_active(str((payload or {}).get("id", "")))
    except Exception:
        pass
    return r


@app.delete("/personas/{pid}")
async def personas_delete(pid: str, request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, 403)
    return {"ok": personas.delete(pid)}


@app.post("/games/quiz")
async def games_quiz(payload: dict):
    """Quiz écrit par l'IA sur le thème choisi ; sans modèle (ou s'il se trompe de format), des questions toutes prêtes."""
    p = payload or {}
    theme = str(p.get("theme") or "culture générale")[:80]
    n = max(3, min(10, int(p.get("n") or 5)))
    level = str(p.get("level") or "moyen")[:20]
    qs = []
    try:
        txt = await asyncio.wait_for(llm.chat([{"role": "user", "content": char_mod.QUIZ_PROMPT.format(n=n, theme=theme, level=level)}],
                                              think=False, options_override={"temperature": 0.7, "num_predict": 1800}), 90)
        qs = char_mod.parse_quiz(txt, n)
    except Exception:
        qs = []
    if len(qs) < 3:
        import random
        qs = random.sample(char_mod.QUIZ_BANK, min(n, len(char_mod.QUIZ_BANK)))
        return {"questions": qs, "theme": "culture générale", "fallback": True}
    return {"questions": qs, "theme": theme}



# =============================================================================== Compagnon de bureau (V4)
from tools import companion as comp_mod, emotions as emo_mod, pc_actions as pc_mod, music_now as music_mod, listening as listen_mod

companion_settings = comp_mod.CompanionSettings(DATA / "memory" / "compagnon.json")
modules = comp_mod.Modules(DATA / "memory" / "modules.json")
hardware = comp_mod.HardwareProfile(DATA / "memory" / "materiel.json")
emotions = emo_mod.Emotions(DATA / "memory" / "emotions.json")
mood.can_sulk = lambda: bool(_comp_effective().get("feel.sulk", True))
stt.prefs = lambda: _comp_effective()
voice_profiles = listen_mod.VoiceProfiles(DATA / "memory" / "voix")
_UI_EVENTS: list = []


def _active_persona() -> str:
    try:
        return personas.list().get("active", "nyx")
    except Exception:
        return "nyx"


_COMP_CTX = {"app": "", "music": False, "discord": False, "game": False, "t": 0}      # t : dernières nouvelles du personnage du bureau


def _comp_effective() -> dict:
    ctx = dict(_COMP_CTX)
    ctx["persona"] = _active_persona()
    return companion_settings.effective(ctx)["values"]


pc_actions = pc_mod.PCActions(_comp_effective, DATA / "memory" / "pc", audit=audit_log, notify=lambda e: _UI_EVENTS.append(e))
music_now = music_mod.MusicNow(windows_fn=lambda: pc_actions.windows())

agent.companion_settings = companion_settings
agent.modules = modules
agent.emotions = emotions
agent.pc_actions = pc_actions

# chaque événement d'humeur (message, 👍, jeux…) fait aussi bouger les émotions détaillées
_mood_event_orig = mood.event


def _mood_event_both(kind: str):
    r = _mood_event_orig(kind) if kind in ("message", "thumbs_up", "thumbs_down", "game_win", "game_lose", "compliment") else mood.get()
    try:
        d = emotions.event(kind)
        _UI_EVENTS.append({"kind": "emotion", "emotion": {k: d[k] for k in ("dominant", "label", "emoji", "expression", "intensity")}})
    except Exception:
        pass
    return r


mood.event = _mood_event_both


async def _companion_loop():
    """Actions annoncées dont le délai est passé + événements à pousser vers l'interface."""
    while True:
        try:
            pc_actions.tick()
            power_timer.tick()
            while _UI_EVENTS:
                e = _UI_EVENTS.pop(0)
                await autonomous_runner._broadcast({"type": "ui_event", "action": "companion", **e})
        except Exception:
            pass
        await asyncio.sleep(0.4)


async def _context_loop():
    """Musique, appel Discord, jeu, fenêtre active : ce sur quoi s'appuient les situations et les règles du Compagnon.
    Pendant un jeu en plein écran, le modèle laisse la carte graphique au jeu."""
    since, freed, n = 0.0, False, 0
    while True:
        await asyncio.sleep(5)
        n += 1
        try:
            eff, pc = _comp_effective(), phone_hub.pc
            game, call, front = await asyncio.to_thread(lambda: (pc.playing(), pc.in_call(), pc.foreground()["title"]))
            _COMP_CTX["discord"] = call
            if n % 2:
                _COMP_CTX["music"] = bool(eff.get("music.detect")) and await music_now.playing()
            if time.time() - _COMP_CTX["t"] > 10:      # le personnage du bureau, lui, le voit mieux que nous
                _COMP_CTX.update(game=game, app=front[:200] if eff.get("context.window_title", True) else "")
            since = (since or time.time()) if game else 0.0
            if not game:
                freed = False
            elif not freed and not llm.active and eff.get("game.unload", True) and time.time() - since > 15 and time.time() - getattr(llm, "last_used", 0) > 60:
                freed = True
                if await llm.is_reachable() and await llm.loaded_models():
                    await llm.unload_models()
        except Exception:      # noqa: BLE001 — un détail illisible (fenêtre fermée entre-temps) : on regarde au tour suivant
            continue


@on_start
async def _companion_start():
    asyncio.get_event_loop().create_task(_companion_loop())
    asyncio.get_event_loop().create_task(_context_loop())


def _deny():
    return JSONResponse({"error": "Réservé à l'interface."}, 403)


def _err(e: Exception):
    return JSONResponse({"error": str(e)}, 400)


# ---------------------------------------------------------------- réglages
@app.get("/companion/schema")
def companion_schema():
    return companion_settings.schema()


@app.get("/companion/settings")
def companion_settings_get(persona: str = "", app_name: str = "", music: str = "", discord: str = "", game: str = "", minute: str = ""):
    ctx = {"persona": persona or _active_persona(), "app": app_name or _COMP_CTX["app"],
           "music": (music == "1") if music else _COMP_CTX["music"], "discord": (discord == "1") if discord else _COMP_CTX["discord"],
           "game": (game == "1") if game else _COMP_CTX["game"]}
    if minute:
        ctx["minute"] = int(minute)
    eff = companion_settings.effective(ctx)
    eff["values"]["general.start_with_windows"] = _boot_on()      # la vérité est le raccourci, pas le réglage
    return {**eff, "raw": companion_settings.raw(), "persona": ctx["persona"], "game": ctx["game"]}


@app.post("/companion/settings")
async def companion_settings_set(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    if p.get("key") == "general.start_with_windows":
        r = await asyncio.to_thread(_boot_set, bool(p.get("value")))
        return {**r, "key": p["key"], "value": _boot_on()} if r["ok"] else _err(ValueError(r["error"]))
    try:
        if "values" in p:
            r = companion_settings.set_many(p["values"], p.get("level", "global"), p.get("target", ""))
        else:
            r = companion_settings.set(p.get("key", ""), p.get("value"), p.get("level", "global"), p.get("target", ""))
    except (ValueError, TypeError) as e:
        return _err(e)
    desk_sync()   # « Sur le bureau » allumé / éteint : on lance ou on ferme le personnage
    return r


@app.post("/companion/settings/reset")
async def companion_settings_reset(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    try:
        return companion_settings.reset(p.get("key", ""), p.get("section", ""), p.get("level", "global"), p.get("target", ""))
    except ValueError as e:
        return _err(e)


@app.post("/companion/preset")
async def companion_preset(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    try:
        return companion_settings.preset(str((payload or {}).get("name", "")))
    except ValueError as e:
        return _err(e)


@app.get("/companion/souvenir")
def companion_memory():
    """Une conversation d'il y a une semaine, un mois ou un an, pour que le personnage en reparle. Rien ne quitte le PC."""
    import random
    if agent.guest:
        return {}
    now = time.time()
    items = [c for c in conversations.list_conversations() if c["messages"] >= 2 and not re.match(r"nouvelle conversation|conversation$", c["title"], re.I)]
    for days, slack, when in ((365, 15, "un an"), (30, 4, "un mois"), (7, 1.5, "une semaine")):
        hits = [c for c in items if abs((now - c["updated_at"]) / 86400 - days) <= slack]
        if hits:
            c = random.choice(hits)
            return {"id": c["id"], "titre": c["title"][:80], "quand": when}
    return {}


@app.post("/companion/context")
def companion_context(payload: dict):
    """La fenêtre du compagnon (ou l'interface) dit ce qui se passe : appli active, musique, Discord, jeu."""
    p = payload or {}
    for k in ("music", "discord", "game"):
        if k in p:
            _COMP_CTX[k] = bool(p[k])
    if "app" in p:
        _COMP_CTX["app"] = str(p["app"])[:200] if _comp_effective().get("context.window_title", True) else ""
    _COMP_CTX["t"] = time.time()
    return companion_settings.effective({**_COMP_CTX, "persona": _active_persona()})


@app.get("/companion/rules")
def companion_rules():
    return {"items": companion_settings.rules()}


@app.post("/companion/rules")
async def companion_rules_save(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    try:
        return companion_settings.save_rule(payload or {})
    except (ValueError, TypeError) as e:
        return _err(e)


@app.delete("/companion/rules/{rid}")
async def companion_rules_delete(rid: str, request: Request):
    if not _ui_only(request):
        return _deny()
    return companion_settings.delete_rule(rid)


@app.get("/companion/export")
def companion_export():
    return companion_settings.export()


@app.post("/companion/import")
async def companion_import(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    try:
        return companion_settings.import_(payload or {})
    except ValueError as e:
        return _err(e)


# ---------------------------------------------------------------- modules et matériel
@app.get("/modules")
def modules_get():
    return modules.state()


@app.post("/modules")
async def modules_set(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    try:
        if p.get("preset"):
            return modules.preset(str(p["preset"]))
        return modules.set(str(p.get("key", "")), bool(p.get("on")))
    except ValueError as e:
        return _err(e)


@app.get("/hardware")
def hardware_get(refresh: str = ""):
    return hardware.features(refresh == "1")


@app.post("/hardware/force")
async def hardware_force(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    return hardware.force(str((payload or {}).get("key", "")), bool((payload or {}).get("on")))


# ---------------------------------------------------------------- émotions
@app.get("/emotions")
def emotions_get(persona: str = ""):
    pid = persona or _active_persona()
    return {**emotions.get(), "traits": emotions.traits(pid), "persona": pid}


@app.post("/emotions/set")
async def emotions_set(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    try:
        d = emotions.set(str(p.get("emotion", "")), float(p.get("intensity", 0.6)), str(p.get("reason", "réglé par toi"))[:120], "toi")
    except (ValueError, TypeError) as e:
        return _err(e)
    _UI_EVENTS.append({"kind": "emotion", "emotion": {k: d[k] for k in ("dominant", "label", "emoji", "expression", "intensity")}})
    return d


@app.post("/emotions/config")
async def emotions_config(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    try:
        return emotions.configure(p.get("mode"), p.get("limits"), p.get("manual"))
    except (ValueError, TypeError) as e:
        return _err(e)


@app.post("/emotions/reset")
async def emotions_reset(request: Request):
    if not _ui_only(request):
        return _deny()
    return emotions.reset()


@app.get("/emotions/archetypes")
def emotions_archetypes(persona: str = ""):
    pid = persona or _active_persona()
    return {"items": emotions.archetypes(), "current": emotions.archetype(pid), "persona": pid}


@app.post("/emotions/archetype")
async def emotions_archetype(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    try:
        r = emotions.set_archetype(str(p.get("persona") or _active_persona()), str(p.get("key", "")), p.get("traits", True) is not False)
    except ValueError as e:
        return _err(e)
    d = emotions.get()
    _UI_EVENTS.append({"kind": "emotion", "emotion": {k: d[k] for k in ("dominant", "label", "emoji", "expression", "intensity")}})
    return r


@app.post("/emotions/traits")
async def emotions_traits(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    return emotions.set_traits(str(p.get("persona") or _active_persona()), p.get("values") or {})


# ---------------------------------------------------------------- actions sur le PC
@app.get("/pc/actions")
def pc_catalog():
    pc_actions.tick()        # filet de sécurité : les actions annoncées partent même si la boucle de fond est en retard
    return pc_actions.catalog()


@app.get("/pc/windows")
def pc_windows():
    return {"items": pc_actions.windows()}


@app.post("/pc/request")
async def pc_request(request: Request, payload: dict):
    """Depuis l'interface (bouton « tester ») : même chemin que l'IA, avec les mêmes niveaux de confirmation."""
    if not _ui_only(request):
        return _deny()
    p = dict(payload or {})
    return pc_actions.request(str(p.pop("action", "")), p, "toi")


@app.post("/pc/confirm/{rid}")
async def pc_confirm(rid: str, request: Request):
    if not _ui_only(request):
        return _deny()
    return pc_actions.confirm(rid)


@app.post("/pc/cancel/{rid}")
async def pc_cancel(rid: str, request: Request):
    if not _ui_only(request):
        return _deny()
    return pc_actions.cancel(rid)


@app.post("/pc/undo")
async def pc_undo(request: Request, payload: dict | None = None):
    if not _ui_only(request):
        return _deny()
    return pc_actions.undo(str((payload or {}).get("id", "")))


@app.post("/pc/stop")
async def pc_stop():
    # pas de garde : le bouton d'arrêt doit TOUJOURS marcher, d'où qu'il vienne (raccourci global, fenêtre du compagnon)
    return pc_actions.stop()


@app.get("/pc/control")
def pc_control_get():
    return {"on": pc_actions.control_active(), "until": pc_actions.control_until, "stopped": pc_actions.stopped}


@app.post("/pc/control")
async def pc_control_set(request: Request, payload: dict):
    """Mode contrôle du PC depuis le chat : l'IA agit sans confirmation (liste fixe d'actions), Échap arrête tout."""
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    r = pc_actions.control(bool(p.get("on")), int(p.get("minutes") or 30))
    audit_log.add("pc_control", {"on": r["on"]}, True, 0, "mode contrôle du PC " + ("activé" if r["on"] else "coupé"))
    return r


@app.post("/pc/resume")
async def pc_resume(request: Request):
    if not _ui_only(request):
        return _deny()
    return pc_actions.resume()


@app.post("/pc/apps")
async def pc_apps(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    return {"items": pc_actions.save_apps((payload or {}).get("items") or [])}


# ---------------------------------------------------------------- musique
@app.get("/music/now")
async def music_get():
    cur = await music_now.now()
    _COMP_CTX["music"] = bool(cur.get("playing"))
    return cur


@app.post("/music/now")
def music_push(payload: dict):
    return music_now.push(payload or {})


@app.post("/music/fact")
async def music_fact(payload: dict):
    p = payload or {}
    title, artist = str(p.get("title", ""))[:200], str(p.get("artist", ""))[:200]
    if not title:
        return {"fact": ""}
    eff = _comp_effective()
    if eff.get("music.facts") == "jamais":
        return {"fact": "", "reason": "Anecdotes désactivées."}

    async def ask(prompt):
        return await llm.chat([{"role": "user", "content": prompt}], think=False, options_override={"temperature": 0.4, "num_predict": 200})
    r = await music_now.fact(title, artist, llm=ask, search=web_tools.web_search, verify=bool(eff.get("music.facts_web", True)))
    if r.get("fact"):
        try:
            mood.event("music")
        except Exception:
            pass
    return r


# ---------------------------------------------------------------- écoute et profils vocaux
@app.get("/listen/status")
def listen_status():
    return {"whisper": stt.installed(), "profiles": voice_profiles.list()}


@app.post("/listen/match")
def listen_match(payload: dict):
    """Teste la détection du nom sur une phrase (utile pour régler son nom de réveil)."""
    p = payload or {}
    eff = _comp_effective()
    name = p.get("name") or eff.get("listen.wake_name") or "Nyx"
    own = voice_profiles.owner() or {}
    return {"match": listen_mod.WakeMatcher([name], aliases=own.get("wake_aliases", [])).match(str(p.get("text", ""))), "aliases": own.get("wake_aliases", [])}


@app.post("/listen/profiles")
async def listen_profile_add(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    sample = None
    if p.get("sample_b64"):
        import base64
        try:
            sample = base64.b64decode(p["sample_b64"])[:8_000_000]
        except Exception:
            return _err(ValueError("Échantillon audio illisible."))
    try:
        return voice_profiles.add(str(p.get("name", "")), bool(p.get("consent")), bool(p.get("owner")), sample,
                                  bool(p.get("can_wake", True)), bool(p.get("can_act", False)))
    except ValueError as e:
        return _err(e)


@app.post("/listen/profiles/{pid}")
async def listen_profile_update(pid: str, request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    try:
        return voice_profiles.update(pid, **{k: v for k, v in (payload or {}).items() if k in ("can_wake", "can_act", "name")})
    except ValueError as e:
        return _err(e)


@app.get("/listen/enroll/script")
def listen_enroll_script(name: str = ""):
    eff = _comp_effective()
    n = name or eff.get("listen.wake_name") or next((p["name"] for p in personas.list().get("items", []) if p["id"] == _active_persona()), "Nyx")
    return {"name": n, "phrases": listen_mod.enroll_script(n), "engine": listen_mod.Embedder().kind}


def _wake_alias(pid: str, wav: bytes, name: str):
    """Si Whisper est installé : écoute comment il transcrit « Hey <nom> » avec TA voix, et retient les variantes
    (ex. « Nix » pour « Nyx ») pour ne plus rater le réveil."""
    try:
        txt = stt.transcribe(wav, ".wav").get("text", "") if stt.installed() else ""      # sans lui souffler le nom : on veut savoir comment il l'entend
        words = [w for w in listen_mod.re.findall(r"[a-z0-9']+", listen_mod.fold(txt)) if not listen_mod.re.fullmatch(listen_mod.WakeMatcher.PREFIX, w)]
        if not words:
            return None
        heard = words[0]
        nm = listen_mod.fold(name).split()[0]
        if heard != nm and listen_mod._lev(heard, nm) <= 2:
            items = voice_profiles._data()
            p = next((y for y in items if y["id"] == pid), None)
            if p is not None:
                p["wake_aliases"] = sorted(set(p.get("wake_aliases", []) + [heard]))[:8]
                voice_profiles._write(items)
            return heard
    except Exception:
        return None
    return None


@app.post("/listen/profiles/{pid}/samples")
async def listen_profile_sample(pid: str, request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    import base64
    p = payload or {}
    try:
        wav = base64.b64decode(p.get("wav_b64", ""))[:8_000_000]
        r = voice_profiles.add_sample(pid, wav, str(p.get("kind", "phrase"))[:10], str(p.get("text", ""))[:200], p.get("index"))
    except (ValueError, TypeError) as e:
        return _err(e)
    if r.get("ok") and p.get("kind") == "wake":
        alias = await asyncio.to_thread(_wake_alias, pid, wav, str(p.get("name") or "Nyx"))
        if alias:
            r["alias"] = alias
    return r


@app.get("/listen/profiles/{pid}")
def listen_profile_get(pid: str):
    try:
        return voice_profiles.get(pid)
    except ValueError as e:
        return _err(e)


@app.delete("/listen/profiles/{pid}/samples/{sid}")
async def listen_profile_sample_delete(pid: str, sid: str, request: Request):
    if not _ui_only(request):
        return _deny()
    try:
        return voice_profiles.delete_sample(pid, sid)
    except ValueError as e:
        return _err(e)


@app.post("/listen/identify")
async def listen_identify(request: Request, payload: dict):
    """« Qui parle ? » sur un enregistrement (« Tester ma voix », et « Ne réagir qu'à ma voix »)."""
    if not _ui_only(request):
        return _deny()
    import base64
    try:
        x = listen_mod.read_wav(base64.b64decode((payload or {}).get("wav_b64", ""))[:8_000_000])
    except (ValueError, TypeError) as e:
        return _err(e)
    return await asyncio.to_thread(voice_profiles.identify, x, bool((payload or {}).get("learn")))


@app.delete("/listen/profiles/{pid}")
async def listen_profile_delete(pid: str, request: Request):
    if not _ui_only(request):
        return _deny()
    return voice_profiles.delete(pid)



# ---------------------------------------------------------------- animations trouvées dans les téléchargements
_ANIM_EXT = (".vrma", ".glb", ".bvh")


@app.get("/anims/local")
def anims_local():
    """Animations (.vrma, .fbx, .bvh et .glb d'animation) récentes dans Téléchargements, Bureau, Documents."""
    found = []
    for folder in {_downloads_dir(), Path.home() / "Desktop", Path.home() / "Bureau", Path.home() / "Documents"}:
        try:
            for p in folder.rglob("*"):
                suf = p.suffix.lower()
                if not p.is_file() or suf not in (".vrma", ".glb", ".fbx", ".bvh") or p.stat().st_size > 60 * 1024 * 1024:
                    continue
                if suf == ".glb" and not re.search(r"anim|mixamo|dance|danse|walk|idle|wave|motion|vrma", p.name, re.I):
                    continue
                found.append({"name": p.name, "path": str(p), "size": p.stat().st_size, "ts": p.stat().st_mtime, "folder": folder.name})
                if len(found) > 200:
                    break
        except OSError:
            continue
    found.sort(key=lambda x: -x["ts"])
    return {"items": found[:60], "downloads": str(_downloads_dir())}


@app.get("/anims/local/file")
def anims_local_file(path: str, request: Request):
    if not _ui_only(request):
        return _deny()
    p = Path(path)
    allowed = [_downloads_dir(), Path.home() / "Desktop", Path.home() / "Bureau", Path.home() / "Documents"]
    try:
        rp = p.resolve()
        if rp.suffix.lower() not in (".vrma", ".glb", ".fbx", ".bvh") or not any(str(rp).startswith(str(a.resolve())) for a in allowed):
            return JSONResponse({"error": "Fichier non autorisé."}, 403)
        return FileResponse(str(rp), media_type="model/gltf-binary")
    except OSError as e:
        return JSONResponse({"error": str(e)}, 404)


# =============================================================================== Démarrage
# ---------- Famille de modèles Noctys sans filtre (NoctysIAFastUncensored & co) ----------
import noctys_models  # noqa: E402

_noctys_jobs: dict[str, dict] = {}


@app.get("/models/noctys")
async def models_noctys():
    """La famille Noctys : installés ou non, tenue en mémoire sur ce PC, conseillés, mesures du banc d'essai."""
    m = _machine()
    try:
        have = {x["name"].lower().removesuffix(":latest") for x in await llm.list_models()}
    except Exception:
        have = set()
    bench = {}
    for bp in (DATA / "memory" / "banc_noctys.json", ROOT / "memory" / "banc_noctys.json"):
        try:
            for r in json.loads(bp.read_text(encoding="utf-8")):
                bench[r.get("model", "")] = r
            break
        except Exception:
            continue
    rec = noctys_models.recommended(m.get("vram_gb", 0), m.get("ram_gb", 0))
    out = []
    for f in noctys_models.FAMILY:
        out.append({k: f[k] for k in ("key", "name", "title", "size_gb", "role", "uses", "cat")} |
                   {"base": f["from"][0], "fit": noctys_models.fits(f, m.get("vram_gb", 0), m.get("ram_gb", 0)),
                    "installed": f["name"] in have or (f.get("alias") or "-") in have, "recommended": f["key"] in rec,
                    "optional": bool(f.get("optional")), "star": bool(f.get("star")), "alias": f.get("alias"),
                    "job": _noctys_jobs.get(f["key"]), "bench": bench.get(f["name"])})
    return {"machine": m, "models": out, "recommended": rec}


async def _ollama_create(target: str, base: str, f: dict):
    async with httpx.AsyncClient(timeout=600) as client:
        r = await client.post(f"{llm.base_url}/api/create", json={"model": target, "from": base, "stream": False,
                              "system": noctys_models.system_prompt(f), "parameters": f["params"]})
    d = {}
    for line in (l for l in r.text.splitlines() if l.strip()):   # une ligne JSON, ou plusieurs si la réponse est diffusée
        try:
            x = json.loads(line)
        except ValueError:
            continue
        d = x
        if x.get("error"):
            break
    if r.status_code >= 400 or d.get("error"):
        raise RuntimeError(d.get("error") or f"HTTP {r.status_code}")


async def _noctys_install(key: str):
    f = noctys_models.BY_KEY[key]
    job = _noctys_jobs[key] = {"status": "telechargement", "base": f["from"][0], "pct": 0, "at": time.time()}
    errors = []
    for base in f["from"]:
        job.update(base=base, status="telechargement", pct=0)

        async def detail(d, job=job):
            if d.get("total"):
                job["pct"] = int(100 * (d.get("done") or 0) / d["total"])
            if d.get("status") == "error":
                job["error"] = d.get("error")
        res = await llm.pull_model(base, on_detail=detail)
        if res.startswith("Erreur"):
            errors.append(f"{base} : {res}")
            continue
        job["status"] = "creation"
        try:
            for target in [f["name"]] + ([f["alias"]] if f.get("alias") else []):   # alias : mêmes fichiers, aucun Go en plus
                await _ollama_create(target, base, f)
        except Exception as e:
            errors.append(f"{base} : {e}")
            continue
        job.update(status="pret", pct=100, at=time.time())
        _installed_cache["at"] = 0
        return
    job.update(status="erreur", error=" | ".join(errors)[:400], at=time.time())


@app.post("/models/noctys/from-hf")
async def models_noctys_from_hf(payload: dict):
    """Marketplace IA : télécharge un GGUF de Hugging Face et en fait un modèle NoctysIA (personnalité sans sermon,
    réglages de vitesse). Nom : noctysia:hf-<dépôt>-<quantification>."""
    p = payload or {}
    pull = str(p.get("pull", ""))
    m = re.fullmatch(r"hf\.co/([A-Za-z0-9._-]+)/([A-Za-z0-9._-]+):([A-Za-z0-9._-]+)", pull)
    if not m:
        return {"ok": False, "result": "Référence Hugging Face invalide (attendu : hf.co/auteur/dépôt:quantification)."}
    slug = re.sub(r"[^a-z0-9.]+", "-", (m.group(2) + "-" + m.group(3)).lower()).strip("-")
    slug = re.sub(r"-?gguf-?", "-", slug).strip("-")[:60]
    kind = p.get("kind") if p.get("kind") in ("chat", "code", "vision", "roleplay", "raisonnement") else "chat"
    base_tpl = {"code": "code", "vision": "vision", "roleplay": "rp24", "raisonnement": "think"}.get(kind, "fast")
    tpl = noctys_models.BY_KEY[base_tpl]
    f = {**tpl, "key": "hf:" + slug, "name": f"noctysia:hf-{slug}", "title": f"NoctysIA:HF-{m.group(2)}", "from": [pull],
         "alias": None, "params": {**tpl["params"], "num_ctx": int(p.get("num_ctx") or 8192)}}
    key = f["key"]
    j = _noctys_jobs.get(key)
    if j and j.get("status") in ("telechargement", "creation"):
        return {"ok": False, "result": "Déjà en cours."}
    noctys_models.BY_KEY[key] = f    # connu le temps de l'installation (non listé dans la famille)
    _noctys_jobs[key] = {"status": "attente", "pct": 0, "at": time.time(), "name": f["name"]}

    async def run():
        try:
            await _noctys_install(key)
            _noctys_jobs[key]["name"] = f["name"]
        except Exception as e:
            _noctys_jobs[key] = {"status": "erreur", "error": str(e)[:300], "at": time.time(), "name": f["name"]}
    asyncio.create_task(run())
    return {"ok": True, "key": key, "name": f["name"], "result": f"Installation de {f['name']} lancée."}


@app.get("/models/noctys/job")
def models_noctys_job(key: str):
    return {"job": _noctys_jobs.get(key)}


@app.post("/models/noctys/install")
async def models_noctys_install(payload: dict):
    keys = (payload or {}).get("keys") or [(payload or {}).get("key")]
    started = []
    for k in keys:
        if k not in noctys_models.BY_KEY:
            continue
        j = _noctys_jobs.get(k)
        if j and j.get("status") in ("telechargement", "creation"):
            continue
        _noctys_jobs[k] = {"status": "attente", "pct": 0, "at": time.time()}
        started.append(k)

    async def run_all():
        for k in started:          # l'un après l'autre : la connexion et le disque ne sont pas partagés
            try:
                await _noctys_install(k)
            except Exception as e:
                _noctys_jobs[k] = {"status": "erreur", "error": str(e)[:300], "at": time.time()}
    if started:
        asyncio.create_task(run_all())
    return {"ok": bool(started), "started": started,
            "result": ("Installation lancée : " + ", ".join(noctys_models.BY_KEY[k]["title"] for k in started)) if started else "Déjà en cours."}


# ---------- Préférences de l'interface, gardées aussi côté serveur ----------
# L'interface range ses choix (thème, fond, panneaux…) dans le navigateur. En passant d'une fenêtre à une autre
# (Edge → application native, nouveau PC, profil effacé), on les retrouve grâce à cette copie.
UI_PREFS_PATH = DATA / "memory" / "interface.json"


@app.get("/ui/prefs")
def ui_prefs_get():
    try:
        return json.loads(UI_PREFS_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {"items": {}, "at": 0}


@app.post("/ui/prefs")
async def ui_prefs_set(request: Request):
    if not _ui_only(request):
        return {"ok": False}
    raw = await request.body()
    if len(raw) > 2_000_000:
        return {"ok": False, "result": "trop gros"}
    try:
        items = json.loads(raw.decode("utf-8")).get("items", {})
    except Exception:
        return {"ok": False}
    items = {str(k)[:200]: str(v)[:200_000] for k, v in items.items() if isinstance(k, str)}
    UI_PREFS_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = UI_PREFS_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps({"items": items, "at": time.time()}, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, UI_PREFS_PATH)
    return {"ok": True, "count": len(items)}


# ---------- Conditions d'utilisation et confidentialité ----------
LEGAL_DIR = ROOT / "legal"
LEGAL_DOCS = {"conditions": "CONDITIONS_UTILISATION.md", "confidentialite": "CONFIDENTIALITE.md", "licences": "LICENCES_TIERS.md",
              "licence": "../LICENSE", "credits": "CREDITS.md"}
LEGAL_ACCEPT = DATA / "memory" / "legal.json"


def _legal_version() -> str:
    try:
        return (LEGAL_DIR / "VERSION").read_text(encoding="utf-8").strip()
    except OSError:
        return ""


@app.get("/legal/status")
def legal_status():
    try:
        acc = json.loads(LEGAL_ACCEPT.read_text(encoding="utf-8"))
    except Exception:
        acc = {}
    v = _legal_version()
    return {"version": v, "accepted": acc.get("version") == v and bool(acc.get("adult")), "accepted_version": acc.get("version"),
            "accepted_at": acc.get("at"), "docs": [{"id": k, "file": f.split("/")[-1]} for k, f in LEGAL_DOCS.items()]}


@app.get("/legal/doc")
def legal_doc(name: str = "conditions"):
    f = LEGAL_DOCS.get(name)
    if not f:
        return {"error": "Document inconnu."}
    try:
        return {"name": name, "text": (LEGAL_DIR / f).resolve().read_text(encoding="utf-8")}
    except OSError:
        return {"error": "Document introuvable."}


@app.post("/legal/accept")
def legal_accept(request: Request, payload: dict):
    if not _ui_only(request):
        return {"ok": False, "result": "Seulement depuis l'interface."}
    p = payload or {}
    if not p.get("adult") or not p.get("accept"):
        return {"ok": False, "result": "Il faut confirmer ta majorité et accepter les conditions."}
    LEGAL_ACCEPT.parent.mkdir(parents=True, exist_ok=True)
    LEGAL_ACCEPT.write_text(json.dumps({"version": _legal_version(), "adult": True, "at": time.time(), "via": "application"},
                                       ensure_ascii=False, indent=2), encoding="utf-8")
    return {"ok": True}


# ---------- Profil de la machine (petits PC → stations de travail) ----------
from tools import machine_tier as _mt  # noqa: E402


def _tier_info() -> dict:
    gpus = system_monitor.gpu() or []
    m = _machine()
    try:
        import psutil
        cores = psutil.cpu_count(logical=False) or 0
    except Exception:
        cores = 0
    d = _mt.resolve(_mt.detect(gpus, m.get("ram_gb", 0), cores), str(_config_get("machine.tier", "auto") or "auto"),
                    str(_config_get("machine.reserve_gb", "auto") or "auto"))
    vram, ram = d["vram_total_gb"], m.get("ram_gb", 0)
    rec = noctys_models.recommended(vram, ram)
    if d["tier"] == "station":   # les gros modèles qui débordent un peu restent rapides sur une station (MoE, RAM rapide)
        rec += [f["key"] for f in noctys_models.FAMILY if f["key"] not in rec and noctys_models.fits(f, vram, ram) == "mixte"]
    d["noctys"] = [{"key": k, "title": noctys_models.BY_KEY[k]["title"], "size_gb": noctys_models.BY_KEY[k]["size_gb"]} for k in rec]
    perf = CONFIG["model"].get("performance") or {}
    d.update(num_ctx=int(perf.get("num_ctx") or d["num_ctx"]), ctx_auto="model.performance.num_ctx" not in _load_saved_settings(), model_gb=_adapted["model_gb"], reserve=str(_config_get("machine.reserve_gb", "auto") or "auto"),
             free=_free_memory(gpus), guard=GUARD["last"],
             gpu=(gpus[0].get("name") if gpus else "") or "", effets=str(_config_get("interface.effets", "auto") or "auto"))
    d["choices"] = [{"id": k, "label": v["label"], "desc": v["desc"]} for k, v in _mt.TIERS.items()]
    return d


async def _model_size_gb(name: str) -> float:
    try:
        async with httpx.AsyncClient(timeout=5) as c:
            tags = (await c.get(f"{llm.base_url}/api/tags")).json().get("models", [])
        want = {name, f"{name}:latest"}
        return next((round((t.get("size") or 0) / 1024 ** 3, 1) for t in tags if t.get("name") in want), 0.0)
    except Exception:
        return 0.0


_adapted = {"model": None, "ctx": 0, "model_gb": 0.0}
# base_vram : ce que Windows et les autres programmes occupent sur la carte quand aucun modèle n'est chargé
GUARD = {"base_vram": 1.0, "low": 0, "freed_at": 0.0, "last": ""}


def _free_memory(gpus: list) -> dict:
    """Go libres en ce moment. vram vaut None si la carte ne dit pas ce qu'elle utilise (AMD, Intel)."""
    vram = None
    known = [g for g in gpus or [] if g.get("mem_total_mb") and g.get("mem_used_mb") is not None]
    if known:
        g = max(known, key=lambda x: x["mem_total_mb"])
        vram = round((g["mem_total_mb"] - g["mem_used_mb"]) / 1024, 1)
    try:
        import psutil
        ram = round(psutil.virtual_memory().available / 1024 ** 3, 1)
    except Exception:
        ram = None
    return {"vram": vram, "ram": ram}


async def _adapt_machine(first: bool = False) -> None:
    """Règle NoctysAI sur le matériel présent : contexte (selon la mémoire vraiment libre et le modèle), cœurs, Ollama,
    en gardant la réserve de mémoire promise aux autres programmes. Un contexte choisi à la main n'est jamais touché."""
    name = llm.models.get("general", llm.model)
    loaded = await _loaded_models_safe()
    if not first and _adapted["model"] == name and loaded:
        return      # changer le contexte d'un modèle chargé le ferait recharger (10 à 20 s)
    info = await asyncio.to_thread(_tier_info)
    if not loaded and info["free"]["vram"] is not None:
        GUARD["base_vram"] = max(0.6, round(info["vram_max_gb"] - info["free"]["vram"], 1))
    size = await _model_size_gb(name)
    saved, perf = _load_saved_settings(), CONFIG["model"].setdefault("performance", {})
    if "model.performance.num_ctx" not in saved:
        perf["num_ctx"] = _mt.context_for(info["vram_max_gb"], size, info["tier"], info["reserve_vram_gb"] + GUARD["base_vram"], _ollama_compat_on())
    if "model.performance.num_thread" not in saved:
        perf.pop("num_thread", None)      # Ollama compte lui-même les cœurs rapides de ce processeur
    llm.performance = dict(perf)
    if size:
        _adapted.update(model=name, ctx=int(perf.get("num_ctx") or 0), model_gb=size)
    if first and IS_WINDOWS:
        try:
            prefs = json.loads((ROOT / "lancement.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            prefs = {}
        cur, keep = prefs.get("ollama_env") or {}, "OLLAMA_GPU_OVERHEAD"
        if prefs.get("ollama_prudent") and prefs["ollama_prudent"] != BOOT_VERSION:      # nouvelle version : on redonne sa chance au réglage normal
            prefs.pop("ollama_prudent")
            (ROOT / "lancement.json").write_text(json.dumps(prefs), encoding="utf-8")
        want = {keep: info["env"][keep]} if prefs.get("ollama_prudent") else \
            {k: v for k, v in info["env"].items() if not (_ollama_compat_on() and k in OLLAMA_COMPAT_ENV)}
        new = {k: v for k, v in want.items() if cur.get(k) != v or os.environ.get(k) != v}
        if new:
            await asyncio.to_thread(_ollama_persist_env, new)
            if size and not loaded and not llm.active:      # réserve nouvelle : prise en compte tout de suite, une seule fois
                await asyncio.to_thread(_ollama_stop)
                await asyncio.sleep(2)
                await asyncio.to_thread(_ollama_start)


async def _memory_guard_loop():
    """Garde la réserve libre en permanence. Ollama la respecte quand il charge un modèle, mais ne bouge plus ensuite : si un jeu
    ou un montage vidéo se lance après, on libère le modèle dès que l'IA ne travaille plus. Au message suivant il se
    recharge en 5 à 20 s, avec la place qui reste à ce moment-là."""
    await asyncio.sleep(45)
    while True:
        try:
            await _memory_guard()
        except Exception as e:  # noqa: BLE001
            _log_startup("réserve de mémoire", e)
        await asyncio.sleep(10)


async def _memory_guard():
    loaded = await _loaded_models_safe()
    if not loaded:
        GUARD["low"] = 0
        return
    info = await asyncio.to_thread(_tier_info)
    free, why = info["free"], ""
    # 25 % de tolérance : la réserve respire un peu, sinon on déchargerait pour quelques centaines de Mo
    if free["vram"] is not None and free["vram"] < info["reserve_vram_gb"] * 0.75:
        why = f"{free['vram']:g} Go libres sur la carte graphique".replace(".", ",")
    elif free["ram"] is not None and free["ram"] < info["reserve_ram_gb"] * 0.75 and any((m.get("gpu_percent") or 0) < 97 for m in loaded):
        why = f"{free['ram']:g} Go de RAM libres".replace(".", ",")      # seulement si le modèle occupe vraiment de la RAM
    GUARD["low"] = GUARD["low"] + 1 if why else 0
    now = time.time()
    if GUARD["low"] < 3 or llm.active or now - getattr(llm, "last_used", 0) < 60 or now - GUARD["freed_at"] < 300:
        return
    await llm.unload_models()
    GUARD.update(low=0, freed_at=now, last=f"À {time.strftime('%H:%M')}, il ne restait que {why} : le modèle a été libéré pour tes autres programmes.")
    _adapted["model"] = None
    await asyncio.sleep(3)
    await _adapt_machine()


@app.post("/machine/reserve")
async def machine_reserve_set(request: Request, payload: dict):
    """Mémoire à laisser libre pour les autres programmes ; Ollama est relancé pour en tenir compte (10 à 20 s)."""
    if not _ui_only(request):
        return {"ok": False, "result": "Seulement depuis l'interface."}
    if llm.active:
        return {"ok": False, "result": "L'IA est en train de répondre : réessaie juste après."}
    r = apply_settings({"machine.reserve_gb": str((payload or {}).get("value", "auto"))})
    if r["errors"]:
        return {"ok": False, "result": r["errors"][0]}
    info = await asyncio.to_thread(_tier_info)
    await llm.unload_models() if await _loaded_models_safe() else None
    if IS_WINDOWS:
        await asyncio.to_thread(_ollama_persist_env, {"OLLAMA_GPU_OVERHEAD": info["env"]["OLLAMA_GPU_OVERHEAD"]})
        await asyncio.to_thread(_ollama_stop)
        await asyncio.sleep(2)
        await asyncio.to_thread(_ollama_start)
    _adapted["model"] = None
    await _adapt_machine()
    v = info["reserve_vram_gb"] or info["reserve_ram_gb"]
    return {"ok": True, "result": "NoctysAI laisse maintenant " + f"{v:g}".replace(".", ",") + " Go libres." if v else "NoctysAI peut utiliser toute la mémoire."}


async def _adapt_machine_loop():
    first = True
    while True:
        try:
            await _adapt_machine(first)
            first = False
        except Exception as e:  # noqa: BLE001
            _log_startup("adaptation au matériel", e)
        await asyncio.sleep(4 if _adapted["model"] is None else 20)      # modèle changé, ou Ollama pas encore prêt


@app.get("/machine/tier")
async def machine_tier_get():
    return await asyncio.to_thread(_tier_info)


@app.post("/machine/tier")
async def machine_tier_set(request: Request, payload: dict):
    """Change le profil (auto ou forcé) ; avec apply=true, règle Ollama en conséquence et le relance (10 à 20 s)."""
    if not _ui_only(request):
        return {"ok": False, "result": "Seulement depuis l'interface."}
    p = payload or {}
    tier = str(p.get("tier") or "auto")
    r = apply_settings({"machine.tier": tier})
    if r["errors"]:
        return {"ok": False, "result": r["errors"][0]}
    info = await asyncio.to_thread(_tier_info)
    if p.get("apply"):
        env = info["env"]
        for k, v in env.items():
            os.environ[k] = v
            if IS_WINDOWS:
                subprocess.run(["setx", k, v], capture_output=True, timeout=30, creationflags=NO_WINDOW)
        try:
            lj = ROOT / "lancement.json"
            prefs = json.loads(lj.read_text(encoding="utf-8")) if lj.exists() else {}
            prefs["ollama_env"] = env
            prefs.pop("ollama_prudent", None)
            lj.write_text(json.dumps(prefs), encoding="utf-8")
        except Exception:
            pass
        saved = _load_saved_settings()
        if saved.pop("model.performance.num_ctx", None) is not None:      # le contexte suit de nouveau la carte et le modèle
            _write_saved_settings(saved)
        await _adapt_machine(True)
        info = await asyncio.to_thread(_tier_info)
        await asyncio.to_thread(_ollama_stop)
        await asyncio.sleep(2)
        await asyncio.to_thread(_ollama_start)
        return {"ok": True, "result": f"Profil « {info['label']} » appliqué : Ollama relancé, contexte {info['num_ctx']}.", "tier": info}
    return {"ok": True, "result": f"Profil « {info['label']} » choisi.", "tier": info}


# ---------- Bibliothèque de documents (collections, citations, recherche hybride) ----------
from tools.library import Library  # noqa: E402


async def _lib_embed(text: str):
    return await llm.embed(text)


library = Library(DATA / "memory" / "bibliotheque", _lib_embed)
agent.library = library


def _lib_bg(coro):
    asyncio.create_task(coro)


@app.get("/library")
def library_get():
    return {"collections": library.collections(), "active": library.meta().get("active", ""), "job": library.job}


@app.post("/library/collections")
def library_create(payload: dict):
    return {"ok": True, **library.create(str((payload or {}).get("name", "")))}


@app.delete("/library/collections/{cid}")
def library_delete(request: Request, cid: str):
    if not _ui_only(request):
        return {"ok": False}
    try:
        return {"ok": library.delete(cid)}
    except ValueError:
        return {"ok": False}


@app.post("/library/{cid}/upload")
async def library_upload(request: Request, cid: str, name: str = "document"):
    if not _ui_only(request):
        return {"ok": False, "result": "Seulement depuis l'interface."}
    data = await request.body()
    if not data or len(data) > 300_000_000:
        return {"ok": False, "result": "Fichier vide ou trop gros (300 Mo maximum)."}
    try:
        p = library.store_file(cid, name, data)
    except ValueError:
        return {"ok": False, "result": "Collection inconnue."}
    if library.job.get("status") == "run":
        library.pending = getattr(library, "pending", []) + [(cid, p)]
        return {"ok": True, "queued": True}
    _lib_bg(_lib_run(cid, [p]))
    return {"ok": True}


async def _lib_run(cid, paths):
    await library.add_paths(cid, paths)
    while getattr(library, "pending", []):
        batch = [x for x in library.pending]
        library.pending = []
        for c in {c for c, _ in batch}:
            await library.add_paths(c, [p for cc, p in batch if cc == c])


@app.post("/library/{cid}/add")
def library_add(cid: str, payload: dict):
    """Ajoute des fichiers ou dossiers de ton espace de travail."""
    paths = []
    for rel in (payload or {}).get("paths", [])[:200]:
        try:
            paths.append(_ws_path(str(rel)))
        except PermissionError:
            continue
    if not paths:
        return {"ok": False, "result": "Aucun fichier valide."}
    _lib_bg(_lib_run(cid, paths))
    return {"ok": True}


@app.delete("/library/{cid}/docs/{did}")
def library_remove(request: Request, cid: str, did: str):
    if not _ui_only(request):
        return {"ok": False}
    try:
        return {"ok": library.remove_doc(cid, did)}
    except ValueError:
        return {"ok": False}


@app.post("/library/active")
def library_active(payload: dict):
    return {"active": library.set_active(str((payload or {}).get("id") or ""))}


@app.get("/library/search")
async def library_search(q: str, c: str = "", k: int = 8):
    return {"results": await library.search(q, c, max(1, min(k, 20)))}


@app.get("/library/file")
def library_file(c: str, d: str):
    try:
        p = library.file_of(c, d)
    except ValueError:
        p = None
    if not p:
        return JSONResponse({"error": "Document introuvable."}, 404)
    return FileResponse(str(p), headers={"Content-Disposition": "inline"})


# ---------- Recherche globale (Ctrl+K) : conversations, mémoire, documents, fichiers ----------
@app.get("/search/all")
async def search_all(q: str = ""):
    q = (q or "").strip()
    if len(q) < 2:
        return {"groups": []}
    from tools.library import fold as _fold
    words = [w for w in _fold(q).split() if len(w) > 1]
    groups = []
    try:
        conv = conversations.search(q)[:6]
        groups.append({"id": "conversations", "label": "Conversations", "items": [
            {"title": c.get("title", "Conversation"), "hint": ((c.get("match") or {}).get("snippet") or "")[:90], "id": c.get("id")} for c in conv]})
    except Exception:
        pass
    try:
        mem = [m for m in memory_store.list_all() if all(w in _fold(m.get("text", "") + " " + m.get("tags", "")) for w in words)][:5]
        groups.append({"id": "memoire", "label": "Mémoire", "items": [{"title": m.get("text", "")[:90], "id": m.get("id")} for m in mem]})
    except Exception:
        pass
    try:
        hits = await asyncio.wait_for(library.search(q, "", 5), timeout=4)
        groups.append({"id": "documents", "label": "Documents", "items": [
            {"title": h["cite"], "hint": h["text"][:90], "collection": h["collection"], "doc": h["doc"], "page": h["page"]} for h in hits]})
    except Exception:
        pass
    try:
        files, n = [], 0
        for f in WORKSPACE.rglob("*"):
            n += 1
            if n > 5000 or len(files) >= 6:
                break
            if f.is_file() and all(w in _fold(f.name) for w in words):
                files.append({"title": f.name, "hint": str(f.relative_to(WORKSPACE)).replace("\\", "/"), "path": str(f.relative_to(WORKSPACE)).replace("\\", "/")})
        groups.append({"id": "fichiers", "label": "Fichiers", "items": files})
    except Exception:
        pass
    return {"groups": [g for g in groups if g["items"]]}


# ---------- Qui a le droit de parler à ce port ? Ce PC, et rien d'autre ----------
# Les téléphones ont leur propre port, chiffré (voir « Contrôle depuis le téléphone » plus bas).
from tools import mobile as _mob  # noqa: E402
LOCAL_NAMES = {"127.0.0.1", "localhost", "::1", "host.docker.internal", "testserver"}


def _local_name(value: str) -> bool:
    try:
        return (urllib.parse.urlsplit(value if "//" in value else "//" + value).hostname or "") in LOCAL_NAMES
    except ValueError:
        return False


def _from_here(conn) -> bool:
    """Vrai si la demande vient de l'interface de NoctysAI ou d'un programme de ce PC. Faux pour un site web ouvert dans ton navigateur : sans ça,
    n'importe quelle page pourrait écrire à ton IA (les navigateurs laissent un site ouvrir une WebSocket vers 127.0.0.1)."""
    h = conn.headers
    if not _mob.is_loopback(conn.client.host if conn.client else ""):
        return False
    if h.get("host") and not _local_name(h["host"]):      # un nom de domaine piégé qui pointe vers 127.0.0.1
        return False
    if h.get("origin") is not None:
        return _local_name(h["origin"]) if h["origin"] != "null" else False
    return not (h.get("sec-fetch-site") == "cross-site" and h.get("sec-fetch-mode") != "navigate")


@app.middleware("http")
async def _only_here(request: Request, call_next):
    if _from_here(request):
        return await call_next(request)
    key = str(_config_get("api.key", "") or "").strip()      # API locale (/v1) appelée par une page web de ton choix : seulement avec ta clé
    if request.url.path.startswith("/v1/") and key and request.headers.get("authorization", "") == f"Bearer {key}" and _mob.is_loopback(request.client.host if request.client else ""):
        return await call_next(request)
    return JSONResponse({"error": "Accès refusé : ce port n'accepte que NoctysAI sur ce PC. Pour ton téléphone, ouvre la page Téléphone."}, 403)


def _loopback(request: Request) -> bool:
    return _mob.is_loopback(request.client.host if request.client else "")


# ---------- Mode Équipe : un modèle planifie, un autre exécute (avec les outils), un troisième relit ----------
TEAM_PLAN = ("Tu es le PLANIFICATEUR d'une équipe d'IA. Découpe la demande en 2 à 6 étapes concrètes et courtes, avec les outils "
             "probables (recherche web, code, fichiers, VM…) et le piège à éviter. Pas de réponse à la demande elle-même, seulement le plan.")
TEAM_REVIEW = ("Tu es le RELECTEUR d'une équipe d'IA. Vérifie la réponse ci-dessous : exactitude, réponse complète à la demande, "
               "code qui tourne, sources, clarté. Si elle est bonne, réponds exactement « OK » suivi d'une phrase. Sinon, réponds "
               "« À CORRIGER : » puis la liste précise des corrections (pas de réponse réécrite).")


async def _team_models() -> tuple[str, str]:
    planner = str(_config_get("team.planner", "") or "")
    reviewer = str(_config_get("team.reviewer", "") or "")
    if not planner:
        planner = (await model_for_mode("rapide"))[0] or llm.resolve_model()
    if not reviewer:
        reviewer = (await model_for_mode("ultra"))[0] or llm.resolve_model()
    return planner, reviewer


async def _team_run(user_message, history, on_event, mode, think_level):
    planner, reviewer = await _team_models()
    await on_event("thought", f"👥 Équipe : {planner} planifie, le modèle habituel exécute, {reviewer} relit.")
    ctx = [m for m in history if m.get("role") in ("user", "assistant")][-6:]
    try:
        plan = await asyncio.wait_for(llm.chat([{"role": "system", "content": TEAM_PLAN}, *ctx, {"role": "user", "content": user_message}],
                                               model=planner, think=False), timeout=90)
    except Exception as e:
        plan = ""
        await on_event("thought", f"Planificateur indisponible ({e}) : l'exécutant continue seul.")
    if plan.strip():
        await on_event("thought", "🗺 Plan du planificateur :\n" + plan.strip()[:1500])
    task = user_message + (f"\n\n[Plan proposé par le planificateur de ton équipe — suis-le s'il est bon :\n{plan.strip()[:2000]}]" if plan.strip() else "")
    final = await agent.run(task, history, on_event, mode=mode, think_level=think_level)
    try:
        verdict = await asyncio.wait_for(llm.chat([{"role": "system", "content": TEAM_REVIEW},
                                                   {"role": "user", "content": f"DEMANDE :\n{user_message[:4000]}\n\nRÉPONSE À VÉRIFIER :\n{str(final)[:9000]}"}],
                                                  model=reviewer, think=False), timeout=150)
    except Exception as e:
        await on_event("thought", f"Relecteur indisponible ({e}) : réponse gardée telle quelle.")
        return final
    v = verdict.strip()
    if v.upper().startswith("OK") or "À CORRIGER" not in v.upper():
        await on_event("thought", "✅ Relecteur : " + (v[:400] or "validé"))
        return final
    await on_event("thought", "✍ Relecteur : " + v[:1500])
    fix = (f"{user_message}\n\n[Ta première réponse a été relue par le relecteur de l'équipe. Donne la version CORRIGÉE complète, "
           f"en tenant compte de ces remarques (sans les citer) :\n{v[:3000]}]\n\nTa première réponse :\n{str(final)[:6000]}")
    corrected = await agent.run(fix, history, on_event, mode=mode, think_level=think_level)
    return str(corrected).rstrip() + "\n\n*— version relue et corrigée par l'équipe*"


# ---------- Projets de code dans la VM (dossier partagé workspace/vm_shared/<projet>) ----------
VM_SHARED = WORKSPACE / "vm_shared"


def _proj_dir(name: str) -> Path | None:
    if not re.fullmatch(r"[\w.\- ]{1,80}", name or ""):
        return None
    p = (VM_SHARED / name).resolve()
    return p if p.parent == VM_SHARED.resolve() and p.is_dir() else None


@app.get("/codeproj")
def codeproj_list():
    VM_SHARED.mkdir(parents=True, exist_ok=True)
    out = []
    for d in sorted(VM_SHARED.iterdir(), key=lambda x: -x.stat().st_mtime):
        if d.is_dir() and not d.name.startswith("."):
            files = [f for f in d.rglob("*") if f.is_file() and not any(p in ("node_modules", ".git", "__pycache__", ".venv", "venv") for p in f.parts)]
            out.append({"name": d.name, "files": len(files), "updated": max((f.stat().st_mtime for f in files), default=d.stat().st_mtime),
                        "size": sum(f.stat().st_size for f in files)})
    photos = sorted((WORKSPACE / "vm_photos").glob("*.png"), key=lambda f: -f.stat().st_mtime)[:24] if (WORKSPACE / "vm_photos").exists() else []
    return {"projects": out, "photos": [f"vm_photos/{f.name}" for f in photos]}


@app.get("/codeproj/tree")
def codeproj_tree(name: str):
    d = _proj_dir(name)
    if not d:
        return {"error": "Projet introuvable."}
    items = []
    for f in sorted(d.rglob("*")):
        if any(p in ("node_modules", ".git", "__pycache__", ".venv", "venv") for p in f.relative_to(d).parts):
            continue
        if f.is_file():
            items.append({"path": f.relative_to(d).as_posix(), "size": f.stat().st_size, "mtime": f.stat().st_mtime})
        if len(items) >= 800:
            break
    return {"name": name, "files": items}


@app.get("/codeproj/zip")
def codeproj_zip(name: str):
    """« Récupérer sur mon PC » : tout le projet en .zip (sans node_modules, .git, venv, caches)."""
    import io as _io, zipfile as _zip
    from fastapi.responses import Response
    d = _proj_dir(name)
    if not d:
        return JSONResponse({"error": "Projet introuvable."}, 404)
    buf = _io.BytesIO()
    with _zip.ZipFile(buf, "w", _zip.ZIP_DEFLATED) as z:
        for f in d.rglob("*"):
            rel = f.relative_to(d)
            if f.is_file() and not any(p in ("node_modules", ".git", "__pycache__", ".venv", "venv") for p in rel.parts):
                z.write(f, f"{d.name}/{rel.as_posix()}")
    safe = re.sub(r"[^\w.-]+", "_", d.name)
    return Response(buf.getvalue(), media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="{safe}.zip"'})


# ---------- Partage : fichiers .noctys-pack (thèmes, personnages, modèles de conversation, recettes) ----------
# Un pack ne contient QUE des données (JSON) : aucun code, aucune clé, aucun compte. Aperçu avant import ; rien n'est
# écrasé (les doublons reçoivent un nouvel identifiant).
PACK_KINDS = {"themes": "Thèmes", "personas": "Personnages", "templates": "Modèles de conversation", "recipes": "Recettes"}
_PACK_SECRET = re.compile(r"(api[_-]?key|token|password|mot de passe|secret|bearer|sk-[a-z0-9]{10,})", re.I)


def _pack_items(kind: str) -> list[dict]:
    if kind == "themes":
        return theme_store.list()
    if kind == "personas":
        return [x for x in personas.list().get("items", []) if not x.get("builtin")]
    if kind == "templates":
        return [t for t in conv_templates.all() if not t.get("builtin")]
    if kind == "recipes":
        return recipes.list()
    return []


@app.get("/packs/export")
def packs_export(kinds: str = "themes,personas,templates,recipes", name: str = "Mon pack"):
    import io as _io, zipfile as _zip
    from fastapi.responses import Response
    chosen = [k for k in kinds.split(",") if k in PACK_KINDS]
    manifest = {"format": "noctys-pack", "version": 1, "name": name[:60], "created": time.time(), "app": BOOT_VERSION, "contents": {}}
    buf = _io.BytesIO()
    with _zip.ZipFile(buf, "w", _zip.ZIP_DEFLATED) as z:
        for k in chosen:
            items = [it for it in _pack_items(k) if not _PACK_SECRET.search(json.dumps(it, ensure_ascii=False))]
            manifest["contents"][k] = len(items)
            z.writestr(f"{k}.json", json.dumps(items, ensure_ascii=False, indent=2))
        z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
    safe = re.sub(r"[^\w-]+", "_", name)[:40] or "pack"
    return Response(buf.getvalue(), media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="{safe}.noctys-pack"'})


def _read_pack(raw: bytes) -> dict:
    import io as _io, zipfile as _zip
    with _zip.ZipFile(_io.BytesIO(raw)) as z:
        names = z.namelist()
        if "manifest.json" not in names:
            raise ValueError("ce fichier n'est pas un pack NoctysAI")
        if any(not re.fullmatch(r"[a-z]+\.json", n) for n in names):
            raise ValueError("pack refusé : il contient autre chose que des données (fichiers non autorisés)")
        man = json.loads(z.read("manifest.json"))
        if man.get("format") != "noctys-pack":
            raise ValueError("format inconnu")
        out = {"manifest": man, "items": {}}
        for k in PACK_KINDS:
            if f"{k}.json" in names:
                items = json.loads(z.read(f"{k}.json"))
                if isinstance(items, list):
                    out["items"][k] = [it for it in items if isinstance(it, dict)][:200]
        return out


@app.post("/packs/preview")
async def packs_preview(request: Request):
    raw = await request.body()
    try:
        p = _read_pack(raw)
    except Exception as e:
        return {"ok": False, "result": f"Pack illisible : {e}"}
    return {"ok": True, "name": p["manifest"].get("name", "Pack"), "app": p["manifest"].get("app", ""),
            "contents": {k: [str(it.get("name") or it.get("title") or it.get("id") or "?")[:60] for it in v] for k, v in p["items"].items()}}


@app.post("/packs/import")
async def packs_import(request: Request, kinds: str = ""):
    if not _ui_only(request):
        return {"ok": False, "result": "Seulement depuis l'interface."}
    try:
        p = _read_pack(await request.body())
    except Exception as e:
        return {"ok": False, "result": f"Pack illisible : {e}"}
    want = set(kinds.split(",")) if kinds else set(PACK_KINDS)
    done = {}
    for k, items in p["items"].items():
        if k not in want:
            continue
        n = 0
        for it in items:
            if _PACK_SECRET.search(json.dumps(it, ensure_ascii=False)):
                continue
            it = {**it}
            it.pop("id", None)
            try:
                if k == "themes":
                    theme_store.save(it, "pack")
                elif k == "personas":
                    if personas.save(it).get("error"):
                        continue
                elif k == "templates":
                    conv_templates.save(it)
                elif k == "recipes":
                    recipes.save(it)
                n += 1
            except Exception:
                continue
        done[k] = n
    return {"ok": True, "imported": done, "result": "Importé : " + ", ".join(f"{v} {PACK_KINDS[k].lower()}" for k, v in done.items()) if done else "Rien importé."}


# ---------- Studio vidéo (images + texte + voix → MP4 sous-titré) ----------
from tools.video_studio import VideoStudio  # noqa: E402
video_studio = VideoStudio(WORKSPACE, tts)
agent.video_studio = video_studio


@app.get("/video")
def video_get():
    return {**video_studio.status(), "videos": video_studio.list()}


@app.post("/video/ffmpeg/install")
async def video_ffmpeg_install(request: Request):
    if not _ui_only(request):
        return {"ok": False}
    return await asyncio.to_thread(video_studio.install_ffmpeg)


def _video_paths(items) -> list[Path]:
    out = []
    for rel in (items or [])[:60]:
        try:
            p = _ws_path(str(rel))
        except PermissionError:
            continue
        if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".bmp"):
            out.append(p)
    return out


@app.post("/video/make")
async def video_make(payload: dict):
    p = payload or {}
    if video_studio.job.get("status") == "run":
        return {"ok": False, "result": "Une vidéo est déjà en cours de montage."}
    imgs = _video_paths(p.get("images"))
    music = None
    if p.get("music"):
        try:
            music = _ws_path(str(p["music"]))
        except PermissionError:
            music = None
    video_studio.job = {"status": "run", "label": "Préparation…", "pct": 1}
    asyncio.create_task(video_studio.make(imgs, str(p.get("script") or ""), str(p.get("engine") or "edge"), str(p.get("voice") or ""),
                                          str(p.get("format") or "16:9"), music, p.get("subs", True) is not False, str(p.get("title") or "")))
    return {"ok": True}


@app.post("/video/script")
async def video_script(payload: dict):
    """L'IA écrit le texte parlé d'une vidéo à partir d'un sujet (sans indications de mise en scène)."""
    p = payload or {}
    subject = str(p.get("subject") or "").strip()[:500]
    secs = max(15, min(int(p.get("seconds") or 45), 300))
    if not subject:
        return {"error": "Donne un sujet."}
    words = int(secs * 2.4)
    prompt = (f"Écris le texte, lu à voix haute, d'une vidéo de {secs} secondes (environ {words} mots) sur : {subject}. "
              "Phrases courtes et vivantes, une accroche dès la première phrase, une conclusion nette. Uniquement le texte parlé : "
              "pas de titre, pas de didascalies, pas d'émojis, pas de hashtags.")
    try:
        txt = await llm.chat([{"role": "user", "content": prompt}], think=False)
    except Exception as e:
        return {"error": f"Le modèle ne répond pas : {e}"}
    return {"script": re.sub(r"<think>.*?</think>", "", txt, flags=re.S).strip()}


# ---------------------------------------------------------------- composants Python optionnels (installés avec uv)
from tools import py_components as pycomp_mod  # noqa: E402

py_components = pycomp_mod.Components(ROOT, notify=lambda e: _UI_EVENTS.append(e))


@app.get("/components")
def components_get(fresh: bool = False):
    return py_components.state(fresh)


@app.post("/components/install")
async def components_install(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    keys = (payload or {}).get("keys") or []
    try:
        return py_components.install([str(k) for k in keys][:10])
    except ValueError as e:
        return _err(e)


# ---------------------------------------------------------------- personnage sur le bureau (outils/compagnon_bureau.py)
# Avant, l'interrupteur « Sur le bureau » ne faisait que changer un réglage : il fallait lancer Compagnon.bat à la main.
# Maintenant le serveur lance le personnage (et pywebview s'il manque, avec uv) et le ferme quand on l'éteint.
DESK = {"proc": None, "state": "off", "error": "", "installing": False}


def _desk_wanted() -> bool:
    try:
        return bool(companion_settings.effective({"persona": _active_persona()})["values"].get("general.enabled", False))
    except Exception:
        return False


def _desk_native() -> bool:
    """Le personnage dans NoctysAI.exe : fenêtre transparente dessinée par Windows, sans Python."""
    exe = ROOT / "NoctysAI.exe"
    loader = ROOT / "venv" / "Lib" / "site-packages" / "webview" / "lib" / "runtimes" / "win-x64" / "native" / "WebView2Loader.dll"
    if not exe.exists() or not loader.exists() or DESK.get("native_failed"):
        return False
    try:
        p = subprocess.Popen([str(exe), "/compagnon", str(int(_config_get("server.port", 8787) or 8787))], cwd=str(ROOT))
    except OSError:
        return False
    try:
        p.wait(4)      # il refuse de démarrer (WebView2 trop ancien…) : fenêtre de secours
        DESK["native_failed"] = p.returncode != 0
        return p.returncode == 0
    except subprocess.TimeoutExpired:
        DESK.update(proc=p, state="on", error="")
        _UI_EVENTS.append({"kind": "desk", "state": "on"})
        return True


def _desk_spawn():
    if _desk_native():
        return
    py = pycomp_mod.venv_python(ROOT)
    if not pycomp_mod.is_installed(py, "fenetre"):
        DESK.update(state="installation", installing=True, error="")
        _UI_EVENTS.append({"kind": "desk", "state": "installation"})
        code, _ = pycomp_mod.fast_install(py, list(pycomp_mod.COMPONENTS["fenetre"]["pkgs"]))
        DESK["installing"] = False
        if code != 0:
            DESK.update(state="erreur", error="pywebview n'a pas pu s'installer (connexion ?)")
            _UI_EVENTS.append({"kind": "desk", "state": "erreur", "error": DESK["error"]})
            return
    if not _desk_wanted():
        DESK["state"] = "off"
        return
    pyw = py.with_name("pythonw.exe")
    exe = pyw if pyw.exists() else py
    port = int(_config_get("server.port", 8787) or 8787)
    try:
        log = open(ROOT / "logs" / "compagnon.log", "a", encoding="utf-8")
        DESK["proc"] = subprocess.Popen([str(exe), str(ROOT / "outils" / "compagnon_bureau.py"), "--port", str(port)], cwd=str(ROOT),
                                        stdout=log, stderr=subprocess.STDOUT, creationflags=NO_WINDOW)
        DESK.update(state="on", error="")
        _UI_EVENTS.append({"kind": "desk", "state": "on"})
    except OSError as e:
        DESK.update(state="erreur", error=str(e))


def desk_sync():
    if not IS_WINDOWS:
        return
    p = DESK["proc"]
    alive = bool(p and p.poll() is None)
    want = _desk_wanted()
    if want and not alive and not DESK["installing"]:
        threading.Thread(target=_desk_spawn, daemon=True).start()
    elif not want and alive:
        try:
            p.terminate()
        except OSError:
            pass
        DESK.update(proc=None, state="off")


@app.post("/app/show")
async def app_show(request: Request, payload: dict | None = None):
    """Le personnage du bureau demande d'ouvrir une page dans NoctysAI."""
    if not _ui_only(request):
        return _deny()
    await autonomous_runner._broadcast({"type": "ui_event", "action": "goto", "tab": str((payload or {}).get("tab") or "chat"),
                                          "conversation": str((payload or {}).get("conversation") or "")})
    exe = ROOT / "NoctysAI.exe"
    if IS_WINDOWS and exe.exists():
        subprocess.Popen([str(exe)], cwd=str(ROOT))      # déjà ouverte : elle revient au premier plan
    return {"ok": True}


@app.get("/companion/desk")
def companion_desk():
    p = DESK["proc"]
    if DESK["state"] == "on" and p and p.poll() is not None:
        DESK.update(state="erreur", error=f"le personnage s'est fermé (code {p.returncode}) : réessaie avec le bouton Relancer")
    return {"state": DESK["state"], "error": DESK["error"], "wanted": _desk_wanted(), "windows": IS_WINDOWS}


@app.post("/companion/desk/restart")
def companion_desk_restart(request: Request):
    if not _ui_only(request):
        return _deny()
    p = DESK["proc"]
    if p and p.poll() is None:
        try:
            p.terminate()
        except OSError:
            pass
    DESK.update(proc=None, state="off", error="")
    desk_sync()
    return {"ok": True}


def _desk_boot():
    time.sleep(8)          # laisse le serveur répondre avant que le personnage ne l'appelle
    desk_sync()


threading.Thread(target=_desk_boot, daemon=True).start()


# ---------- Discord : bot officiel piloté par l'IA (page désactivée par défaut) ----------
from tools.discord_bot import DiscordBot, DiscordError
import noctys_models as _nm_discord


def _discord_prompt() -> str:
    return _nm_discord.STYLE.format(title="NoctysAI", extra="").strip()


discord_bot = DiscordBot(DATA / "memory" / "discord.json", llm=llm, system_prompt=_discord_prompt,
                         audit=lambda a, d: audit_log.add(a, {}, True, 0, d),
                         offline=lambda: bool(_config_get("app.offline", False)))


@app.get("/discord/status")
def discord_status():
    return discord_bot.status()


@app.post("/discord/config")
def discord_config(payload: dict, request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    try:
        r = discord_bot.set_config(payload or {})
    except DiscordError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    if "token" in (payload or {}):
        audit_log.add("discord_token", {}, True, 0, "jeton du bot Discord " + ("enregistré" if r["has_token"] else "effacé"))
    return r


@app.post("/discord/test")
async def discord_test(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    try:
        return await discord_bot.test()
    except DiscordError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    except Exception as e:
        return JSONResponse({"error": f"Discord injoignable : {type(e).__name__}"}, status_code=502)


@app.post("/discord/start")
def discord_start(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    try:
        r = discord_bot.start()
    except DiscordError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    audit_log.add("discord_start", {}, True, 0, "bot Discord démarré")
    return r


@app.post("/discord/stop")
async def discord_stop():
    # Pas de garde : arrêter est toujours permis (comme /pc/stop)
    r = await discord_bot.stop()
    audit_log.add("discord_stop", {}, True, 0, "bot Discord arrêté")
    return r


# ---------- Fonds de l'interface V2 : vidéos, images et GIF, gardés dans ~/.noctysai/fonds ----------
from tools.fonds import FondError, Fonds
fonds = Fonds(Path(os.environ.get("NOCTYS_HOME") or Path.home() / ".noctysai") / "fonds")


def _fond(request, fn, *a):
    """request=None : lecture simple. Sinon l'action est réservée à la page de l'interface."""
    if request is not None and not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    try:
        return fn(*a)
    except FondError as e:
        return JSONResponse({"error": str(e)}, status_code=e.status)
    except PermissionError:
        return JSONResponse({"error": "Fichier utilisé par un autre programme : réessaie dans un instant."}, status_code=409)
    except OSError as e:
        return JSONResponse({"error": f"Disque : {e.strerror or type(e).__name__}"}, status_code=500)


@app.get("/fonds")
def fonds_list():
    from tools.video_studio import ffmpeg_path
    return _fond(None, lambda: {"items": fonds.list(), "etat": fonds.state(), "ffmpeg": bool(ffmpeg_path())})


@app.put("/fonds/etat")
async def fonds_state(request: Request):
    try:
        body = json.loads(await request.body() or b"{}")
    except ValueError:
        return JSONResponse({"error": "Réglages illisibles."}, status_code=400)
    return _fond(request, fonds.set_state, body if isinstance(body, dict) else {})


@app.get("/fonds/pc")
def fonds_pc(request: Request):
    """Vidéos, GIF et images trouvés dans Téléchargements, Vidéos, Images et Bureau."""
    home = Path.home()
    dirs = [_downloads_dir()] + [home / n for n in ("Videos", "Vidéos", "Pictures", "Images", "Desktop", "Bureau")]
    return _fond(request, lambda: {"items": fonds.scan([d for i, d in enumerate(dirs) if d.is_dir() and d not in dirs[:i]])})


@app.get("/fonds/pc/{token}")
def fonds_pc_file(token: str):      # le jeton, tiré au hasard, n'est donné qu'à l'interface
    def go():
        p, mime = fonds.pc_file(token)
        return FileResponse(str(p), media_type=mime, headers={"Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff"})
    return _fond(None, go)


@app.post("/fonds/pc/{token}")
async def fonds_pc_add(token: str, request: Request):
    return await asyncio.to_thread(_fond, request, fonds.pc_add, token)


@app.post("/fonds")
async def fonds_add(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    tmp = None
    try:
        await asyncio.to_thread(fonds.room, int(request.headers.get("content-length") or 0))
        tmp, size = fonds.temp(), 0
        with open(tmp, "wb") as f:      # écrit au fil de l'eau : une vidéo de 2 Go ne passe pas par la mémoire
            async for chunk in request.stream():
                size += len(chunk)
                if size > 4 * 1024 ** 3:
                    raise FondError("Fichier trop gros (4 Go au plus).", 413)
                await asyncio.to_thread(f.write, chunk)
        return await asyncio.to_thread(_fond, request, fonds.commit, tmp, urllib.parse.unquote(request.headers.get("x-name") or "Fond"))
    except FondError as e:
        return JSONResponse({"error": str(e)}, status_code=e.status)
    except OSError as e:
        return JSONResponse({"error": f"Disque : {e.strerror or type(e).__name__}"}, status_code=500)
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)


@app.get("/fonds/{item}/fichier")
def fonds_file(item: str):
    def go():
        p, mime = fonds.file(item)
        return FileResponse(str(p), media_type=mime, headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})
    return _fond(None, go)


@app.get("/fonds/{item}/miniature")
def fonds_thumb(item: str):
    return _fond(None, lambda: FileResponse(str(fonds.thumb(item)), media_type="image/jpeg", headers={"Cache-Control": "no-cache"}))


@app.post("/fonds/{item}/miniature")
async def fonds_thumb_set(item: str, request: Request):
    return _fond(request, fonds.set_thumb, item, await request.body())


@app.get("/fonds/{item}/conversion")
def fonds_job(item: str):
    return fonds.jobs.get(item) or {"etat": "aucune"}


@app.post("/fonds/{item}/conversion")
def fonds_convert(item: str, request: Request):
    from tools.video_studio import ffmpeg_path
    exe = ffmpeg_path()
    if not exe:
        return JSONResponse({"error": "FFmpeg manque : installe-le (30 Mo) pour convertir cette vidéo.", "ffmpeg": False}, status_code=424)
    return _fond(request, fonds.convert, item, exe)


@app.patch("/fonds/{item}")
async def fonds_patch(item: str, request: Request):
    try:
        patch = json.loads(await request.body() or b"{}")
    except ValueError:
        return JSONResponse({"error": "Fiche illisible."}, status_code=400)
    return _fond(request, fonds.update, item, patch if isinstance(patch, dict) else {})


@app.delete("/fonds/{item}")
def fonds_delete(item: str, request: Request):
    return _fond(request, fonds.delete, item)


# ---------- Bibliothèque 3D : personnages et animations, gardés dans ~/.noctysai (toutes fenêtres, toutes versions) ----------
from tools.library3d import Library3D, Library3DError
library3d = Library3D(Path(os.environ.get("NOCTYS_HOME") or Path.home() / ".noctysai") / "modeles3d", ROOT / "static" / "personnages")


def _lib3d(fn, *a):
    try:
        return fn(*a)
    except Library3DError as e:
        return JSONResponse({"error": str(e)}, status_code=e.status)


@app.get("/bibliotheque3d/{kind}")
def lib3d_list(kind: str):
    return _lib3d(lambda: {"items": library3d.list(kind)})


@app.get("/bibliotheque3d/{kind}/{item}/fichier")
def lib3d_file(kind: str, item: str):
    return _lib3d(lambda: FileResponse(str(library3d.file(kind, item)), media_type="application/octet-stream"))


@app.post("/bibliotheque3d/{kind}")
async def lib3d_add(kind: str, request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    try:
        meta = json.loads(urllib.parse.unquote(request.headers.get("x-meta") or "{}"))
    except ValueError:
        return JSONResponse({"error": "Fiche illisible."}, status_code=400)
    data = await request.body()
    return await asyncio.to_thread(_lib3d, library3d.add, kind, meta, data)


@app.patch("/bibliotheque3d/{kind}/{item}")
async def lib3d_patch(kind: str, item: str, request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    try:
        patch = json.loads(await request.body() or b"{}")
    except ValueError:
        return JSONResponse({"error": "Fiche illisible."}, status_code=400)
    return _lib3d(library3d.update, kind, item, patch)


@app.delete("/bibliotheque3d/{kind}/{item}")
def lib3d_delete(kind: str, item: str, request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    return _lib3d(library3d.delete, kind, item)


PERSO3D = library3d.root / "choix.json"     # personnage choisi : le même dans toutes les fenêtres


@app.get("/personnage3d")
def perso3d_get():
    try:
        return json.loads(PERSO3D.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"at": 0}


@app.post("/personnage3d")
async def perso3d_set(request: Request):
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    raw = await request.body()
    try:
        d = json.loads(raw) if len(raw) < 400_000 else {}
    except ValueError:
        d = {}
    if not isinstance(d.get("avatarCfg"), dict):
        return JSONResponse({"error": "Réglage illisible."}, status_code=400)
    keep = {k: d.get(k) for k in ("at", "avatarCfg", "avatarTune", "voiceProfile")}
    library3d._write(PERSO3D, json.dumps(keep, ensure_ascii=False).encode("utf-8"))
    return {"ok": True}


# ---------- Telegram : parler à l'IA de son PC depuis n'importe où (page désactivée par défaut) ----------
from tools.telegram_bot import TelegramBot, TelegramError


def _pc_state_text() -> str:
    s = system_monitor.snapshot(False)
    if s.get("error"):
        return s["error"]
    rows = [f"Processeur : {round(s['cpu']['percent'])} %", f"Mémoire : {s['ram']['used_h']} sur {s['ram']['total_h']}"]
    for g in s.get("gpu") or []:
        rows.append(f"{g.get('name', 'Carte graphique')} : {round(g.get('util') or 0)} %, "
                    f"{(g.get('mem_used_mb') or 0) / 1024:.1f} Go sur {(g.get('mem_total_mb') or 0) / 1024:.1f} Go")
    if s.get("disk"):
        rows.append(f"Disque : {s['disk']['free_h']} libres")
    return "\n".join(rows + [f"Modèle : {llm.models.get('general', '')}"])


telegram_bot = TelegramBot(DATA / "memory" / "telegram.json", llm=llm, system_prompt=_discord_prompt,
                           audit=lambda a, d: audit_log.add(a, {}, True, 0, d), transcribe=stt.transcribe, stats=_pc_state_text,
                           remind=lambda text, when: reminders.tool_add(text, when).split(" [id ")[0],
                           offline=lambda: bool(_config_get("app.offline", False)), remote=lambda cmd, arg: _telegram_remote(cmd, arg))


async def _task_finished(state: dict, result: str):
    await telegram_bot.notify(f"✅ Tâche terminée : {str(state.get('goal', ''))[:200]}\n\n{result[:1500]}", "tasks")

autonomous_runner.on_finished = _task_finished


@app.get("/telegram/status")
def telegram_status(request: Request):
    if not _ui_only(request):   # l'état contient le code de liaison
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    return telegram_bot.status()


@app.post("/telegram/{action}")
async def telegram_action(action: str, request: Request):
    if action == "stop":        # arrêter est toujours permis
        r = await telegram_bot.stop()
        audit_log.add("telegram_stop", {}, True, 0, "bot Telegram arrêté")
        return {"state": r["state"]}
    if not _ui_only(request):
        return JSONResponse({"error": "Réservé à l'interface."}, status_code=403)
    try:
        payload = json.loads(await request.body() or b"{}")
        if action == "config":
            if "token" in payload and telegram_bot.running():
                await telegram_bot.stop()
            r = telegram_bot.set_config(payload)
            if "token" in payload:
                audit_log.add("telegram_token", {}, True, 0, "jeton Telegram " + ("enregistré" if r["has_token"] else "effacé"))
            return r
        if action == "test":
            return await telegram_bot.test()
        if action == "code":
            return telegram_bot.new_code()
        if action == "start":
            r = telegram_bot.start()
            audit_log.add("telegram_start", {}, True, 0, "bot Telegram démarré")
            return r
    except (TelegramError, ValueError) as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    return JSONResponse({"error": "Action inconnue."}, status_code=404)


@on_start
async def _bots_autostart():
    for bot in (discord_bot, telegram_bot):
        cfg = bot.status()
        if cfg.get("enabled") and cfg.get("autostart"):
            try:
                bot.start()
            except Exception:
                pass


@on_stop
async def _bots_shutdown():
    for bot in (discord_bot, telegram_bot):
        try:
            await bot.stop()
        except Exception:
            pass


# =============================================================================== Contrôle depuis le téléphone
# Port à part, appairage et tunnel chiffré : tools/mobile.py et tools/phone_link.py. Écran, souris, volume : tools/pc_remote.py.
from tools import bandeau, pc_remote, phone_link  # noqa: E402
from tools.accounts import seal as _seal, unseal as _unseal  # noqa: E402

mobile = _mob.Mobile(DATA / "memory" / "telephones.json", seal=_seal, unseal=_unseal)
_PHONE_FW = "NoctysAI (telephone)"
_PHONE_FW_MARK = DATA / "memory" / "telephone_parefeu.json"


def _phone_who() -> str:
    """« iPhone voit l'écran et tient la souris », ou "" : le texte du bandeau affiché sur le PC."""
    out = []
    for x in [] if pc_actions.stopped else phone_hub.online():
        what = [t for t, on in (("voit l'écran", x["screen"]), ("entend le PC", x["sound"]), ("tient la souris", x["input"])) if on]
        if what:
            out.append(x["name"] + " " + ", ".join(what[:-1]) + (" et " if len(what) > 1 else "") + what[-1])
    return ", ".join(out)


def _phone_cut():
    """« Couper », depuis le bandeau : arrêt immédiat, à réactiver dans la page Téléphone."""
    pc_actions.stop()
    phone_banner.set("")
    if _PHONE_LOOP.get("loop"):
        asyncio.run_coroutine_threadsafe(phone_hub.notify({"t": "stopped", "on": True}), _PHONE_LOOP["loop"])


_PHONE_LOOP: dict = {}
phone_banner = bandeau.Bandeau(_phone_cut)


def _phone_event(what: str, s=None):
    """Prévient l'interface du PC : qui est connecté, et s'il regarde l'écran ou tient la souris."""
    threading.Thread(target=phone_banner.set, args=(_phone_who(),), daemon=True).start()
    _UI_EVENTS.append({"kind": "phone", "what": what, "name": getattr(s, "name", ""), "online": phone_hub.online()})
    if what in ("relié", "écran", "son", "souris et clavier"):
        audit_log.add("telephone", {"telephone": getattr(s, "name", "")}, True, 0, {"relié": "téléphone relié", "écran": "regarde l'écran du PC", "son": "écoute le son du PC"}.get(what, "utilise la souris et le clavier"))


def _phone_file(s, path: Path):
    _UI_EVENTS.append({"kind": "toast", "level": "success", "text": f"{s.name} a envoyé « {path.name} » dans {path.parent}"})
    audit_log.add("telephone_fichier", {"telephone": s.name, "fichier": path.name}, True, 0, "fichier reçu")


def _phone_scope(s):
    """Tout ce qu'un téléphone lance garde ses droits (tâches comprises) et sa conversation."""
    REMOTE.set("complet" if s.can("remote") else "discuter")
    HERE.set(_phone_conv(s.id))


phone_hub = phone_link.Hub(
    app, mobile, pc_remote.PCRemote(DATA / "cache" / "telephone"), static=ROOT / "static", inbox=_downloads_dir() / "Téléphone", attachments=WORKSPACE / "uploads",
    enabled=lambda: bool(_config_get("mobile.enabled", False)), blocked=lambda: pc_actions.stopped,
    greeting=lambda: {"pc": socket_name(), "version": (ROOT / "RELEASE").read_text(encoding="utf-8").strip() if (ROOT / "RELEASE").exists() else ""},
    chat=chat_ws, scope=_phone_scope, on_change=_phone_event, on_file=_phone_file, origin=f"http://127.0.0.1:{CONFIG['server']['port']}")
phone_server = phone_link.PhoneServer(phone_link.PhoneGate(phone_hub))


# ---------- scènes et minuteur d'arrêt (tools/scenes.py) ----------
from tools import scenes as scene_mod  # noqa: E402


def _power_fire(what: str):
    audit_log.add("alimentation", {"action": what}, True, 0, "minuteur d'arrêt")
    if what == "veille":
        phone_hub.pc.sleep()
    else:
        phone_hub.pc.power(what)


def _power_say(text: str, cur: dict):
    _UI_EVENTS.append({"kind": "power", "text": text, "at": cur["at"], "what": cur["what"]})
    if _PHONE_LOOP.get("loop"):
        asyncio.run_coroutine_threadsafe(phone_hub.notify({"t": "power", "d": power_timer.state()}), _PHONE_LOOP["loop"])


power_timer = scene_mod.PowerTimer(_power_fire, _power_say)


class _SceneRunner(scene_mod.Scenes):
    def go(self, scene: dict, source: str = "") -> dict:
        """Depuis un fil quelconque : la scène tourne dans la boucle principale et son résumé part vers l'interface."""
        return asyncio.run_coroutine_threadsafe(_scene_run(scene, source), _PHONE_LOOP["loop"]).result(90)


scenes = _SceneRunner(DATA / "memory" / "pc" / "scenes.json")
pc_actions.pc, pc_actions.timer, pc_actions.run_scene = phone_hub.pc, power_timer, scenes


async def _scene_run(scene: dict, source: str = "") -> dict:
    """Une scène que tu as composée ou choisie : ton appui vaut accord pour chacune de ses étapes. Les interdits et le bouton d'arrêt restent."""
    if pc_actions.stopped:
        return {"ok": False, "error": "Actions bloquées par le bouton d'arrêt."}

    async def free(st):
        if not llm.active and await llm.is_reachable() and await llm.loaded_models():
            await llm.unload_models()

    def desk(st):
        companion_settings.set("general.enabled", st["value"])
        return asyncio.to_thread(desk_sync)

    r = await scenes.run(scene, lambda a, args: pc_actions.from_phone(a, args), {
        "free": free, "desk": desk, "awake": lambda st: keep_awake("scène", st["value"], screen=True),
        "timer": lambda st: power_timer.set(st["what"], st["value"], f"la scène {scene['name']}") and None})
    audit_log.add("scene", {"scene": scene["name"], "depuis": source or "toi"}, r["ok"], 0, r["message"])
    _UI_EVENTS.append({"kind": "scene", "ok": r["ok"], "text": r["message"], "power": power_timer.state()})
    await phone_hub.notify({"t": "power", "d": power_timer.state()})
    return r


@app.get("/pc/scenes")
def pc_scenes():
    return {"items": scenes.list(), "steps": {k: {"label": v[0], "value": v[1]} for k, v in scene_mod.STEPS.items()}, "icons": scene_mod.ICONS, "power": power_timer.state()}


@app.post("/pc/scenes/{action}")
async def pc_scenes_do(action: str, request: Request, payload: dict | None = None):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    if action == "save":
        return {"ok": True, "items": scenes.save(p.get("items"))}
    if action == "reset":
        return {"ok": True, "items": scenes.reset()}
    if action == "run":
        sc = scenes.find(str(p.get("id") or ""))
        return await _scene_run(sc, "toi") if sc else {"ok": False, "error": "Scène introuvable."}
    return JSONResponse({"error": "Action inconnue."}, 404)


@app.post("/pc/timer")
async def pc_timer(request: Request, payload: dict):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    try:
        if p.get("what") == "annuler":
            power_timer.cancel()
        else:
            power_timer.set(str(p.get("what") or "eteindre"), float(p.get("minutes") or 30))
    except (ValueError, TypeError) as e:
        return {"ok": False, "error": str(e)}
    await phone_hub.notify({"t": "power", "d": power_timer.state()})
    return {"ok": True, "power": power_timer.state()}


# ---------- « regarde mon écran » ----------
async def _look_at_screen(question: str, on_event=None) -> str:
    """Une image de ton écran, avec ton accord, pour que l'IA te réponde. Les fenêtres sensibles (banque, mots de passe) y sont noircies."""
    import base64
    level = _comp_effective().get("actions.screen", "demande")
    model = str(llm.resolve_model("vision"))
    if pc_actions.stopped or level == "interdit" or not _comp_effective().get("actions.enabled", True):
        return "ÉCHEC : l'utilisateur n'autorise pas l'IA à regarder son écran (page Compagnon → Actions PC)."
    if REMOTE.get() == "discuter":
        return "ÉCHEC : ce téléphone n'a pas le droit de voir l'écran du PC."
    if level != "libre" and not pc_actions.control_active():
        r = await user_actions.request("Je peux regarder ton écran pour te répondre ? Une seule image, analysée "
                                       + (f"en ligne par {model.split(':', 1)[1]}." if model.startswith("api:") else "sur ton PC."), kind="screen", timeout=300)
        if not r.startswith("L'utilisateur a terminé"):
            return "L'utilisateur ne veut pas que tu regardes son écran. Réponds sans, ou demande-lui de décrire ce qu'il voit."

    def shot():
        pc, mine = phone_hub.pc, None
        w = next((w for w in pc_actions.windows() if w.get("active") and w["app"].lower() == "noctysai.exe"), None)
        try:
            if w:      # NoctysAI est devant : il s'efface un instant, sinon l'IA ne verrait que lui
                mine = w["id"]
                pc_actions.backend.show(mine, 6)
                time.sleep(0.45)
            return pc.capture(pc.front_screen(), 1920, 82)
        finally:
            if mine:
                pc_actions.backend.show(mine, 9)
    r = await asyncio.to_thread(shot)
    if not r.get("jpeg"):
        return "ÉCHEC : l'écran est verrouillé, je ne vois rien."
    dest = WORKSPACE / "captures" / time.strftime("ecran-%Y%m%d-%H%M%S.jpg")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(r["jpeg"])
    audit_log.add("ecran_regarde", {"question": question[:120]}, True, 0, "une image de l'écran, " + ("envoyée à " + model if model.startswith("api:") else "analysée sur le PC"))
    if on_event:
        await on_event("vm_shot", {"path": f"captures/{dest.name}", "caption": "Ton écran, tel que l'IA l'a vu", "at": time.time()})
    try:
        seen = await llm.chat_with_images((question or "Que vois-tu ?") + "\n\nC'est une capture de l'écran de l'utilisateur. Dis quel logiciel est ouvert et ce qu'il montre, recopie "
                                          "mot pour mot les messages d'erreur et les textes utiles à la question, et donne la position des éléments dont tu parles.", [base64.b64encode(r["jpeg"]).decode()], model)
    except Exception as e:      # noqa: BLE001
        return f"ÉCHEC : l'image est prise mais le modèle « {model} » n'a pas su la lire ({str(e)[:160]}). Il faut un modèle qui lit les images (Modèles → rôle vision)."
    return (seen or "").strip()[:5000] + ("\n(Une partie de l'écran était masquée : fenêtre sensible.)" if r.get("masked") else "") + f"\nImage : workspace/captures/{dest.name}"


agent.look_at_screen = _look_at_screen


async def _find_voice(engine: str, voice: str) -> tuple[dict | None, list[str]]:
    """Une voix par son identifiant ou son prénom (« Denise »), les françaises d'abord. Liste injoignable : un identifiant bien formé est accepté tel quel."""
    import difflib
    from tool_docs import plain
    engine = engine or "edge"
    try:
        items = await asyncio.wait_for(tts.voices(engine), 12)
    except Exception:      # noqa: BLE001
        items = []
    if not items:
        return ({"engine": engine, "voice": voice} if engine != "edge" or re.fullmatch(r"[a-z]{2,3}-[A-Z]{2}-\w+Neural", voice) else None), []
    w, rank = plain(voice), (lambda v: (not str(v.get("lang", "")).startswith("fr"), len(v["id"])))
    hit = next((v for v in items if plain(v["id"]) == w), None) or next(iter(sorted((v for v in items if w in plain(v["id"]) or w in plain(str(v.get("name", "")))), key=rank)), None)
    if hit:
        return {"engine": engine, "voice": hit["id"]}, []
    fr = {plain(str(v.get("name", ""))): v["id"] for v in sorted(items, key=rank) if not rank(v)[0]}
    return None, [fr[k] for k in difflib.get_close_matches(w, fr, 3, 0.4)] or list(fr.values())[:6]


agent.find_voice = _find_voice
GESTES = "saluer rire applaudir coeur victoire tourner rythme surprise timide courage reverence pointer oui non reflechir hanches mains_dos cheveux s_etirer bailler ecouter lire ordinateur".split()


def _find_gesture(name: str) -> bool:
    """Le personnage sait-il faire ce geste ? (les gestes de base et leurs synonymes de static/moteur3d.js, ou une animation importée)"""
    from tool_docs import plain
    n = plain(name).strip()
    if not n:
        return False
    base = r"ri[rst]|rigol|mdr|clap|applau|bravo|coeur|love|aime|victo|gagn|peace|tourn|pirouet|surpr|choqu|timid|gen|courage|allez|force|rever|inclin|point|montre|baill|fatig|salu|coucou|bonjour|wave|etir|reflech|ecout"
    if re.search(base, n) or any(g.replace("_", " ") in n.replace("_", " ") for g in GESTES):
        return True
    try:
        return any(plain(str(x.get("name", ""))) and (plain(x["name"]) in n or n in plain(x["name"])) for x in library3d.list("animations"))
    except Exception:      # noqa: BLE001
        return False


agent.find_gesture = _find_gesture


def socket_name() -> str:
    import socket
    return socket.gethostname()


@on_start
async def _phone_start():
    _PHONE_LOOP["loop"] = asyncio.get_running_loop()
    if _config_get("mobile.enabled", False):
        await phone_server.start()

    async def tidy():
        n = 0
        while True:
            on = bool(_config_get("mobile.enabled", False)) and phone_server.listening
            keep_awake("téléphone relié", on and bool(_config_get("mobile.awake", False)) and bool(mobile.devices()))
            keep_awake("écran vu du téléphone", any(x["screen"] for x in phone_hub.online()), screen=True)      # sinon l'image devient noire
            await asyncio.sleep(5)
            n += 1
            if phone_banner.text:      # la souris est lâchée depuis 30 s : le bandeau le dit, ou s'en va
                await asyncio.to_thread(phone_banner.set, _phone_who())
            if n % 60 == 0:
                await phone_hub.tidy()
    asyncio.create_task(tidy())


@on_stop
async def _phone_stop():
    phone_banner.close()
    await phone_server.stop()


# ---------- pare-feu de Windows ----------
def _phone_exe() -> str:
    import psutil
    return psutil.Process().exe()      # le vrai python, pas le petit lanceur du venv


def _phone_fw_ok() -> bool | None:
    """Vrai si Windows laisse entrer ton téléphone. None hors Windows."""
    if not IS_WINDOWS:
        return None
    try:
        mark = json.loads(_PHONE_FW_MARK.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    r = subprocess.run(["netsh", "advfirewall", "firewall", "show", "rule", f"name={_PHONE_FW}"], capture_output=True, timeout=15, creationflags=NO_WINDOW)
    return r.returncode == 0 and mark.get("exe", "").lower() == _phone_exe().lower()


def _phone_fw(allow: bool) -> dict:
    """Ouvre (ou referme) les ports du téléphone, seulement pour ton réseau local. Windows demande ton accord (administrateur)."""
    if not IS_WINDOWS:
        return {"ok": True}
    exe = _phone_exe().replace("'", "''")
    ps = [f"Get-NetFirewallRule -DisplayName '{_PHONE_FW}' -ErrorAction SilentlyContinue | Remove-NetFirewallRule"]
    if allow:      # un ancien « Annuler » dans l'alerte de Windows laisse une règle qui bloque : elle passerait avant la nôtre
        ps += [f"Get-NetFirewallApplicationFilter -Program '{exe}' -ErrorAction SilentlyContinue | Get-NetFirewallRule | Where-Object {{ $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' }} | Remove-NetFirewallRule",
               f"New-NetFirewallRule -DisplayName '{_PHONE_FW}' -Direction Inbound -Action Allow -Protocol TCP -LocalPort {_mob.PORTS[0]}-{_mob.PORTS[-1]} "
               f"-RemoteAddress LocalSubnet,100.64.0.0/10 -Program '{exe}' -Profile Any | Out-Null"]
    import base64
    code = base64.b64encode(";".join(ps).encode("utf-16-le")).decode()
    import ctypes
    r = ctypes.windll.shell32.ShellExecuteW(None, "runas", "powershell.exe", f"-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand {code}", None, 0)
    if r <= 32:
        return {"ok": False, "error": "Windows a besoin de ton accord pour laisser entrer le téléphone. Clique sur Oui dans la fenêtre qui s'ouvre."}
    if not allow:
        _PHONE_FW_MARK.unlink(missing_ok=True)
        return {"ok": True}
    _PHONE_FW_MARK.parent.mkdir(parents=True, exist_ok=True)
    _PHONE_FW_MARK.write_text(json.dumps({"exe": _phone_exe()}), encoding="utf-8")
    for _ in range(40):
        time.sleep(0.5)
        if _phone_fw_ok():
            return {"ok": True}
    return {"ok": False, "error": "Le pare-feu n'a pas enregistré la règle. Réessaie."}


# ---------- ouverture avec Windows ----------
def _boot_link() -> Path | None:
    return Path(os.environ["APPDATA"]) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup" / "NoctysAI.lnk" if IS_WINDOWS and os.environ.get("APPDATA") else None


def _boot_on() -> bool:
    link = _boot_link()
    return bool(link and link.exists())


def _boot_set(on: bool) -> dict:
    """NoctysAI s'ouvre avec Windows, sans fenêtre : seulement son icône près de l'horloge."""
    link = _boot_link()
    if not link:
        return {"ok": False, "error": "Ce réglage n'existe que sous Windows."}
    if not on:
        link.unlink(missing_ok=True)
        return {"ok": True}
    exe = ROOT / "NoctysAI.exe"
    target, args = (exe, "/discret") if exe.exists() else ("wscript.exe", f'"{ROOT / "NoctysAI.vbs"}"')
    q = lambda x: "'" + str(x).replace("'", "''") + "'"      # noqa: E731
    ps = (f"$s=(New-Object -ComObject WScript.Shell).CreateShortcut({q(link)});$s.TargetPath={q(target)};$s.Arguments={q(args)};$s.WorkingDirectory={q(ROOT)};"
          f"$s.IconLocation={q(ROOT / 'static' / 'agent.ico')};$s.Description='NoctysAI';$s.Save()")
    import base64
    subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-EncodedCommand", base64.b64encode(ps.encode("utf-16-le")).decode()], capture_output=True, timeout=40, creationflags=NO_WINDOW)
    return {"ok": True} if link.exists() else {"ok": False, "error": "Windows n'a pas créé le raccourci de démarrage. Ton antivirus le bloque peut-être."}


# ---------- page « Téléphone » du PC (jamais accessible depuis le réseau) ----------
def _phone_urls() -> list[dict]:
    if not phone_server.port:
        return []
    out = [{"url": f"http://{a['ip']}:{phone_server.port}/m", "name": a["name"], "kind": "maison"} for a in _mob.lan_addresses()]
    ts = _mob.tailscale_address()
    return out + ([{"url": f"http://{ts}:{phone_server.port}/m", "name": "Tailscale", "kind": "dehors"}] if ts else [])


def _qr(text: str) -> str:
    try:
        import io
        import qrcode
        import qrcode.image.svg
        buf = io.BytesIO()
        qrcode.make(text, image_factory=qrcode.image.svg.SvgPathImage, box_size=8, border=2).save(buf)
        return buf.getvalue().decode("utf-8")
    except Exception:
        return ""


@app.get("/phone")
async def phone_state(request: Request):
    if not _ui_only(request):
        return _deny()
    online = {x["id"]: x for x in phone_hub.online()}
    p = mobile.pairing()
    urls, fw = await asyncio.to_thread(_phone_urls), await asyncio.to_thread(_phone_fw_ok)
    return {"enabled": bool(_config_get("mobile.enabled", False)), "listening": phone_server.listening, "port": phone_server.port, "error": phone_server.error,
            "urls": urls, "tailscale": bool(await asyncio.to_thread(_mob.tailscale_address)), "firewall": fw, "rights": _mob.RIGHTS, "stopped": pc_actions.stopped,
            "devices": [{**d, "online": d["id"] in online, "live": online.get(d["id"])} for d in mobile.devices()], "inbox": str(phone_hub.inbox), "power": power_timer.state(),
            "pairing": {"code": p["code"], "left": int(p["until"] - time.time())} if p and not p.get("replace") else None,
            "keep": _launch_prefs().get("fermer") == "arriere_plan", "awake": bool(_config_get("mobile.awake", False)), "boot": _boot_on() if IS_WINDOWS else None,
            "telegram": {"on": telegram_bot.running(), "phones": len(telegram_bot.status()["allowed"])}}


@app.post("/phone/{action}")
async def phone_action(action: str, request: Request, payload: dict | None = None):
    if not _ui_only(request):
        return _deny()
    p = payload or {}
    if action == "enable":
        on = bool(p.get("on"))
        apply_settings({"mobile.enabled": on}, "toi", "contrôle depuis le téléphone")
        ok = await phone_server.start() if on else (await phone_server.stop() or True)
        return {"ok": ok, "error": phone_server.error}
    if action == "firewall":
        return await asyncio.to_thread(_phone_fw, p.get("on", True) is not False)
    if action == "pair":
        if not phone_server.listening:
            return {"ok": False, "error": phone_server.error or "Active d'abord le contrôle depuis le téléphone."}
        rights = _mob.FULL if p.get("full") else p.get("rights") or {}
        r = mobile.start_pairing(rights)
        urls = await asyncio.to_thread(_phone_urls)
        return {"ok": True, "code": r["code"], "expires_in": r["expires_in"], "rights": r["rights"],
                "links": [{**u, "qr": _qr(f"{u['url']}#{r['secret']}")} for u in urls]}
    if action == "pair-stop":
        mobile.cancel_pairing()
        return {"ok": True}
    if action == "device":
        d = mobile.update(str(p.get("id", "")), p.get("name"), p.get("rights"))
        for s in phone_hub.sessions:
            if d and s.id == d["id"]:
                s.name = d["name"]
                await s.push({"t": "rights", "rights": {k: s.can(k) for k in _mob.RIGHTS}})
        return {"ok": bool(d)}
    if action == "remove":
        ok = mobile.revoke(str(p.get("id", "")))
        await phone_hub.drop(str(p.get("id", "")))
        return {"ok": ok}
    if action == "cut":      # coupe tout de suite l'écran, la souris et la télécommande ; à réactiver sur le PC
        pc_actions.stop()
        await asyncio.to_thread(phone_banner.set, "")
        await phone_hub.notify({"t": "stopped", "on": True})
        return {"ok": True}
    if action == "keep":      # fermer la fenêtre arrête tout (défaut), ou laisse NoctysAI près de l'horloge pour le téléphone
        apply_settings({"app.stop_on_close": not p.get("on")}, "toi", "page Téléphone")
        _launch_prefs(fermer="arriere_plan" if p.get("on") else "arreter")
        return {"ok": True}
    if action == "boot":
        return await asyncio.to_thread(_boot_set, bool(p.get("on")))
    if action == "awake":
        apply_settings({"mobile.awake": bool(p.get("on"))}, "toi", "téléphone")
        return {"ok": True}
    if action == "power-cancel":
        await asyncio.to_thread(_phone_power, "annuler", "ce PC")
        return {"ok": True}
    if action == "resume":
        pc_actions.resume()
        await phone_hub.notify({"t": "stopped", "on": False})
        return {"ok": True}
    return JSONResponse({"error": "Action inconnue."}, 404)


# ---------- pages du tunnel : elles n'existent pas sur le réseau, ni pour l'IA ----------
def _phone_need(ok: dict) -> dict:
    if not ok.get("ok"):
        raise phone_link.PhoneError(ok.get("error") or "Refusé.")
    return ok


def _phone_conv(did: str) -> str:
    """La conversation ouverte sur ce téléphone. La première fois : celle du PC, pour continuer là où tu en étais."""
    cid = (mobile.get(did) or {}).get("conv") or ""
    if not conversations.exists(cid):
        cid = conversations.shown if conversations.exists(conversations.shown or "") else conversations.create_conversation()["id"]
    return cid


def _phone_voice() -> dict:
    """La voix choisie sur le PC (Studio voix), pour que l'IA ait la même sur le téléphone."""
    try:
        v = json.loads((ui_prefs_get().get("items") or {}).get("voiceProfile") or "{}")
    except ValueError:
        v = {}
    engine = v.get("engine") if v.get("engine") not in (None, "", "browser") else "edge"
    return {"engine": engine, "voice": (v.get("voices") or {}).get(engine) or "", "opts": {"rate": v.get("rate") or 1, "auto_lang": v.get("autoLang") is not False, **((v.get("opts") or {}).get(engine) or {})}}


def _phone_live():
    if pc_actions.stopped:
        raise phone_link.PhoneError("Actions bloquées par le bouton d'arrêt. Réactive-les sur le PC, page Téléphone.", 423)


@phone_hub.route("GET", "/tel/conv")
async def tel_conv(s, body, q):
    items = await asyncio.to_thread(conversations.search, q["q"]) if q.get("q") else await asyncio.to_thread(conversations.list_conversations)
    return {"items": [{"id": c["id"], "title": c.get("title") or "Conversation", "t": c.get("updated_at"), "pin": bool(c.get("pinned")), "text": (c.get("match") or {}).get("snippet", "")}
                      for c in items if c.get("title") != "Session invité"][:60], "current": _phone_conv(s.id), "pc": conversations.shown}


@phone_hub.route("GET", "/tel/messages")
async def tel_messages(s, body, q):
    cid = _phone_conv(s.id)
    msgs = await asyncio.to_thread(conversations.get_messages, cid)
    n = max(10, min(400, int(q.get("n") or 40)))
    title = (await asyncio.to_thread(conversations._load, cid) or {}).get("title", "")
    return {"id": cid, "title": title, "total": len(msgs), "messages": [{"role": m.get("role"), "content": m.get("content", ""), "ts": m.get("ts")} for m in msgs[-n:]]}


@phone_hub.route("POST", "/tel/conv")
async def tel_conv_open(s, body, q):
    """Ouvre une conversation sur ce téléphone (ou une nouvelle), sans toucher à celle affichée sur le PC."""
    if phone_hub.chat_for(s).running:
        raise phone_link.PhoneError("L'IA répond encore : attends la fin, ou arrête-la.", 409)
    cid = str(body.get("id") or "")
    if cid:
        if not _CONV_ID.match(cid) or not conversations.exists(cid):
            raise phone_link.PhoneError("Cette conversation n'existe plus.", 404)
    else:
        cid = _phone_conv(s.id)
        if conversations.get_messages(cid):      # déjà vide : inutile d'en créer une deuxième
            cid = conversations.create_conversation()["id"]
    mobile.remember(s.id, conv=cid)
    return {"id": cid}


@phone_hub.route("POST", "/tel/speak")
async def tel_speak(s, body, q):
    """Lit une phrase avec la voix de ton IA. Sans Internet : les voix installées sur le PC, jamais celles de Windows."""
    import base64
    text, v, err = str(body.get("text", ""))[:1200], _phone_voice(), ""
    for engine, voice, opts in ((v["engine"], v["voice"], v["opts"]), ("edge", "", {}), ("kokoro", "", {}), ("piper", "", {})):
        try:
            r = await tts.speak(engine, text, voice, {**opts, "ctx": str(body.get("ctx", ""))[:300]})
        except Exception as e:
            r = {"error": str(e)}
        if r.get("audio"):
            return r.get("mime") or "audio/mpeg", base64.b64decode(r["audio"])
        err = err or r.get("error", "")
    raise phone_link.PhoneError(err or "Aucune voix disponible.", 503)


@phone_hub.route("GET", "/tel/pc", "remote")
async def tel_pc(s, body, q):
    def look():
        pc = phone_hub.pc
        try:
            vol = pc.volume()
        except Exception:
            vol = None
        return {"locked": pc.locked(), "front": pc.foreground(), "volume": vol, "screens": pc.screens()}
    r, music = await asyncio.gather(asyncio.to_thread(look), music_now.now())
    return {**r, "music": music if music.get("title") else None, "stopped": pc_actions.stopped, "awake": bool(_config_get("mobile.awake", False)), "power": power_timer.state()}


@phone_hub.route("POST", "/tel/volume", "remote")
async def tel_volume(s, body, q):
    _phone_live()
    try:
        return await asyncio.to_thread(phone_hub.pc.volume, body.get("level"), body.get("mute"))
    except Exception:      # pas d'accès au volume exact : les touches du clavier font le travail
        if body.get("step"):
            return _phone_need(pc_actions.from_phone("volume_up" if body["step"] > 0 else "volume_down", {"steps": min(10, abs(int(body["step"])))}))
        if "mute" in body:
            return _phone_need(pc_actions.from_phone("volume_mute"))
        raise phone_link.PhoneError("Le volume exact n'est pas disponible sur ce PC : utilise les boutons − et +.") from None


@phone_hub.route("POST", "/tel/action", "remote")
async def tel_action(s, body, q):
    a = str(body.get("action", ""))
    if a not in ("media_play_pause", "media_next", "media_prev", "show_desktop", "lock_pc", "tab_next", "tab_prev", "tab_close", "tab_reopen", "tab_new"):
        raise phone_link.PhoneError("Action inconnue.")
    return _phone_need(await asyncio.to_thread(pc_actions.from_phone, a))


@phone_hub.route("GET", "/tel/windows", "remote")
async def tel_windows(s, body, q):
    ws = await asyncio.to_thread(pc_actions.windows)
    return {"items": [{"id": w["id"], "title": w["title"][:120], "app": re.sub(r"\.exe$", "", w["app"], flags=re.I), "min": w["minimized"], "on": w.get("active")}
                      for w in ws if not pc_mod.SENSITIVE.search(w["title"] + " " + w["app"])][:40], "hidden": sum(bool(pc_mod.SENSITIVE.search(w["title"] + " " + w["app"])) for w in ws)}


@phone_hub.route("POST", "/tel/window", "remote")
async def tel_window(s, body, q):
    a = {"focus": "window_focus", "close": "window_close", "min": "window_minimize", "max": "window_maximize"}.get(str(body.get("do")))
    if not a:
        raise phone_link.PhoneError("Action inconnue.")
    return _phone_need(await asyncio.to_thread(pc_actions.from_phone, a, None, int(body.get("id") or -1)))


@phone_hub.route("GET", "/tel/apps", "remote")
async def tel_apps(s, body, q):
    items = await asyncio.to_thread(phone_hub.pc.apps, q.get("refresh") == "1")
    return {"items": [{"name": a["name"], "key": a["key"]} for a in items]}


@phone_hub.route("GET", "/tel/icon", "remote")
async def tel_icon(s, body, q):
    return "image/png", await asyncio.to_thread(phone_hub.pc.app_icon, str(q.get("k", "")))


@phone_hub.route("POST", "/tel/open", "remote")
async def tel_open(s, body, q):
    _phone_live()
    if body.get("url"):
        return _phone_need(await asyncio.to_thread(pc_actions.from_phone, "open_url", {"url": str(body["url"])[:2000]}))
    a = phone_hub.pc.app(str(body.get("key", "")))
    await asyncio.to_thread(phone_hub.pc.open_app, a["id"])
    audit_log.add("telephone_ouvrir", {"application": a["name"]}, True, 0, "ouverte depuis le téléphone")
    return {"ok": True, "name": a["name"]}


def _phone_power(what: str, who: str, minutes: float = 1):
    """Veille, arrêt ou redémarrage, dans une minute par défaut ; annulation. Le PC l'annonce, et on peut l'annuler des deux côtés."""
    if what == "annuler":
        power_timer.cancel()
    elif what == "veille" and minutes <= 1:
        threading.Timer(1.5, phone_hub.pc.sleep).start()      # la réponse part avant
    else:
        power_timer.set(what, minutes, who)
    audit_log.add("telephone_alimentation", {"action": what, "minutes": minutes, "depuis": who}, True, 0, "demandé depuis le téléphone")


@phone_hub.route("POST", "/tel/power", "remote")
async def tel_power(s, body, q):
    _phone_live()
    what = str(body.get("do", ""))
    if what == "eveil":
        apply_settings({"mobile.awake": bool(body.get("on"))}, s.name, "téléphone")
        return {"ok": True, "awake": bool(_config_get("mobile.awake", False))}
    if what not in ("veille", "eteindre", "redemarrer", "annuler"):
        raise phone_link.PhoneError("Action inconnue.")
    await asyncio.to_thread(_phone_power, what, s.name, max(1.0, min(720.0, float(body.get("minutes") or 1))))
    return {"ok": True, "power": power_timer.state()}


@phone_hub.route("GET", "/tel/scenes", "remote")
async def tel_scenes(s, body, q):
    return {"items": [{"id": x["id"], "name": x["name"], "icon": x["icon"], "what": ", ".join(scenes.describe(st) for st in x["steps"])} for x in scenes.list()]}


@phone_hub.route("POST", "/tel/scene", "remote")
async def tel_scene(s, body, q):
    _phone_live()
    sc = scenes.find(str(body.get("id") or ""))
    if not sc:
        raise phone_link.PhoneError("Cette scène n'existe plus.")
    return _phone_need(await _scene_run(sc, s.name))


def _telegram_remote(cmd: str, arg: str) -> str:
    """Commandes du PC tapées dans Telegram : liste fermée, désactivée par défaut, coupée par le bouton d'arrêt. L'IA ne peut pas les lancer."""
    if pc_actions.stopped:
        return "Actions bloquées par le bouton d'arrêt. Réactive-les sur le PC, page Téléphone."
    keys = {"pause": "media_play_pause", "suivant": "media_next", "precedent": "media_prev", "verrouiller": "lock_pc"}
    try:
        if cmd in keys:
            r = pc_actions.from_phone(keys[cmd])
            return ("PC verrouillé." if cmd == "verrouiller" else "C'est fait.") if r.get("ok") else r.get("error", "Refusé.")
        if cmd in ("volume", "muet"):
            v = phone_hub.pc.volume()
            m = re.fullmatch(r"([+-]?)\s*(\d{1,3})\s*%?", arg)
            if cmd == "muet":
                v = phone_hub.pc.volume(mute=not v["mute"])
            elif m:
                n = int(m[2]) / 100
                v = phone_hub.pc.volume(level=max(0.0, min(1.0, v["level"] + n if m[1] == "+" else v["level"] - n if m[1] else n)))
            elif arg:
                return "Écris par exemple /volume 30, /volume +10 ou /volume -10."
            return f"Volume : {round(v['level'] * 100)} %" + (", son coupé." if v["mute"] else ".")
        _phone_power(cmd, "Telegram")
        return {"veille": "Le PC s'endort.", "eteindre": "Le PC s'éteint dans 60 secondes. /annuler pour l'arrêter.",
                "redemarrer": "Le PC redémarre dans 60 secondes. /annuler pour l'arrêter.", "annuler": "Annulé."}[cmd]
    except Exception as e:  # noqa: BLE001
        return f"Impossible : {str(e)[:200]}"


@phone_hub.route("GET", "/tel/screens", "screen")
async def tel_screens(s, body, q):
    return {"items": [{"id": x["id"], "w": x["w"], "h": x["h"], "main": x["main"]} for x in await asyncio.to_thread(phone_hub.pc.screens)]}


@phone_hub.route("GET", "/tel/ask")
async def tel_ask(s, body, q):
    """Ce que l'IA attend de toi. Sans la télécommande, un téléphone ne voit que ce que lui-même a déclenché."""
    return {"items": [{"id": x["id"], "message": x["message"], "kind": x.get("kind", ""), "title": x.get("title", "")} for x in user_actions.list_pending()
                      if x.get("kind") != "envoi" and (s.can("remote") or x.get("level") == "discuter")]}      # un e-mail se valide sur le PC


@phone_hub.route("POST", "/tel/ask")
async def tel_answer(s, body, q):
    item = next((x for x in user_actions.list_pending() if x["id"] == str(body.get("id"))), None)
    if not item or item.get("kind") == "envoi" or not (s.can("remote") or item.get("level") == "discuter"):
        raise phone_link.PhoneError("Cette demande n'attend plus de réponse.", 404)
    return {"ok": user_actions.resolve(item["id"], str(body.get("text", ""))[:2000], bool(body.get("no")))}


@phone_hub.route("GET", "/tel/clip", "input")
async def tel_clip(s, body, q):
    return {"text": await asyncio.to_thread(phone_hub.pc.clip_get)}


@phone_hub.route("POST", "/tel/clip", "input")
async def tel_clip_set(s, body, q):
    _phone_live()
    await asyncio.to_thread(phone_hub.pc.clip_set, str(body.get("text", "")))
    return {"ok": True}


@phone_hub.route("POST", "/tel/say", "remote")
async def tel_say(s, body, q):
    text = str(body.get("text", "")).strip()[:600]
    if not text:
        raise phone_link.PhoneError("Écris ce que le PC doit dire.")
    if not _interfaces():
        raise phone_link.PhoneError("Ouvre NoctysAI sur le PC : c'est elle qui parle.")
    _UI_EVENTS.append({"kind": "phone_say", "text": text, "name": s.name})
    return {"ok": True}


@phone_hub.route("POST", "/tel/stt")
async def tel_stt(s, body, q):
    import base64
    try:
        data = base64.b64decode(str(body.get("data", "")), validate=True)
    except ValueError:
        raise phone_link.PhoneError("Enregistrement illisible.") from None
    r = await asyncio.to_thread(stt.transcribe, data, ".mp4" if "mp4" in str(body.get("mime")) else ".webm", "", "fr")
    if r.get("error"):
        raise phone_link.PhoneError(str(r["error"]))
    return {"text": r.get("text", "")}


@phone_hub.route("GET", "/tel/ia")
async def tel_ia(s, body, q):
    up = await llm.is_reachable()
    stats, tasks = await asyncio.gather(asyncio.to_thread(system_monitor.snapshot, False), asyncio.to_thread(autonomous_runner.list_tasks))
    g = (stats.get("gpu") or [None])[0]
    ram = stats.get("ram") or {}
    order = {"running": 0, "scheduled": 1, "paused": 2}
    tasks = sorted((t for t in tasks or [] if t.get("id") != "learning_mode"), key=lambda t: (order.get(t.get("status"), 3), -float(t.get("updated_at") or t.get("started_at") or 0)))
    return {"ollama": up, "model": llm.resolve_model(), "loaded": [m["name"] for m in await _loaded_models_safe()] if up else [], "online_mode": api_models.mode(),
            "cpu": (stats.get("cpu") or {}).get("percent"), "ram": {"percent": ram.get("percent"), "used": ram.get("used_h"), "total": ram.get("total_h")},
            "gpu": {"name": g.get("name"), "util": g.get("util"), "used": g.get("mem_used_mb"), "total": g.get("mem_total_mb"), "temp": g.get("temp")} if g else None,
            "tasks": [{"id": t["id"], "goal": str(t.get("goal", ""))[:300], "status": t.get("status"), "at": t.get("scheduled_at"), "step": t.get("steps"),
                       "plan": [sum(bool(x.get("done")) for x in t["plan"]), len(t["plan"])] if isinstance(t.get("plan"), list) and t["plan"] else None,
                       "last": next((str(e.get("payload") or "")[:300] for e in reversed(t.get("log") or []) if e.get("type") in ("progress", "done", "error")), "")} for t in tasks[:15]],
            "desk": _desk_wanted(), "stopped": pc_actions.stopped, "control": pc_actions.control_active()}


@phone_hub.route("POST", "/tel/desk", "remote")
async def tel_desk(s, body, q):
    companion_settings.set("general.enabled", bool(body.get("on")))
    await asyncio.to_thread(desk_sync)
    return {"ok": True, "desk": _desk_wanted()}


@phone_hub.route("GET", "/tel/files", "files")
async def tel_files(s, body, q):
    def recent(folder: Path, base: Path, deep: bool):
        out = []
        for f in (folder.rglob("*") if deep else folder.glob("*")):
            rel = f.relative_to(base).as_posix()
            if f.is_file() and not any(x.startswith((".", "_")) or x in ("node_modules", "venv") for x in rel.split("/")):
                st = f.stat()
                out.append({"path": rel, "name": f.name, "size": st.st_size, "t": st.st_mtime})
            if len(out) > 4000:
                break
        return sorted(out, key=lambda x: -x["t"])[:80]
    ws = _ws_path(".")
    return {"ia": await asyncio.to_thread(recent, ws, ws, True), "recus": await asyncio.to_thread(recent, phone_hub.inbox, phone_hub.inbox, False) if phone_hub.inbox.is_dir() else []}


@phone_hub.route("GET", "/tel/file", "files")
async def tel_file(s, body, q):
    if q.get("in") == "recus":
        f = phone_hub.inbox / Path(q.get("path", "")).name
    else:
        f = _ws_path(q.get("path", ""))
    if not f.is_file():
        raise phone_link.PhoneError("Fichier introuvable.", 404)
    return f


@phone_hub.route("POST", "/tel/install")
async def tel_install(s, body, q):
    return mobile.start_transfer(s.id)


@phone_hub.route("POST", "/tel/me")
async def tel_me(s, body, q):
    d = mobile.update(s.id, str(body.get("name", "")))
    s.name = d["name"] if d else s.name
    return {"name": s.name}


@phone_hub.route("POST", "/tel/bye")
async def tel_bye(s, body, q):
    mobile.revoke(s.id)
    asyncio.get_running_loop().call_later(0.5, lambda: asyncio.ensure_future(phone_hub.drop(s.id)))
    return {"ok": True}


# Doit rester TOUT EN BAS : tout ce qui est défini après uvicorn.run() ne serait jamais chargé quand main.py est lancé.
if __name__ == "__main__":
    if os.environ.get("AGENT_IMPORT_CHECK") == "1":
        sys.exit(0)   # vérification d'une auto-modification : tout s'est chargé, on ne lance pas le serveur
    import socket
    import uvicorn

    host, port = CONFIG["server"]["host"], CONFIG["server"]["port"]
    # Après un redémarrage, l'ancien serveur peut tenir le port une seconde de plus : on attend qu'il le lâche
    for _ in range(60):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as _s:
            if _s.connect_ex((host if host not in ("0.0.0.0", "") else "127.0.0.1", port)) != 0:
                break
        if os.environ.get("AGENT_WAIT_PORT") != "1" and os.environ.get("AGENT_SUPERVISED") != "1":
            print(f"Le port {port} est déjà utilisé : l'IA tourne sans doute déjà (http://{host}:{port}/).", file=sys.stderr)
            sys.exit(0)
        time.sleep(0.5)
    uvicorn.run(app, host=host, port=port)
