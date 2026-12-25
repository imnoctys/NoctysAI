"""Modèles par API (en ligne) : Z.ai (GLM), OpenRouter, Groq, Gemini, Mistral, Cerebras, NVIDIA, GitHub…

Tous parlent le format « compatible OpenAI » (POST /chat/completions). Un modèle par API s'utilise comme un
modèle local : son nom est « api:<fournisseur>:<modèle> » (ex. api:zai:glm-4.7-flash), dans n'importe quel rôle.

Les clés sont gardées sur ta machine, chiffrées (DPAPI de Windows), jamais renvoyées à l'interface ni
montrées à l'IA. Créer un compte reste TON geste (e-mail, vérification, CAPTCHA, carte bancaire) : l'app
ouvre les bonnes pages, explique où cliquer, puis teste la clé que tu colles.
"""
from __future__ import annotations

import json
import threading
import time
from pathlib import Path

import httpx

try:
    from tools.accounts import seal, unseal
except Exception:  # pragma: no cover
    seal = unseal = lambda s: s  # noqa: E731

# free : « oui » = offre gratuite permanente (avec limites), « crédits » = crédits offerts, « non » = payant
PROVIDERS = [
    # Sans compte ni clé : accès anonyme prévu par ces services (docs.ovhcloud.com « Anonymous », kilo.ai/docs « Anonymous access »)
    {"id": "auto", "name": "En ligne automatique", "logo": "", "free": "oui", "group": "Sans compte ni clé", "no_key": True, "keyless": True,
     "base_url": "", "signup": "", "keys": "", "docs": "", "models": ["meilleur"], "free_models": ["meilleur"], "steps": [],
     "desc": "Prend le meilleur service gratuit disponible : tes clés gratuites d'abord, puis OVHcloud, puis Kilo."},
    {"id": "ovh", "name": "OVHcloud (Europe)", "logo": "fav:ovhcloud.com", "free": "oui", "group": "Sans compte ni clé", "no_key": True, "keyless": True,
     "base_url": "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1", "signup": "", "keys": "", "docs": "https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started",
     "models": ["gpt-oss-120b", "gpt-oss-20b", "Meta-Llama-3_3-70B-Instruct"], "steps": ["Rien à faire : l'accès est anonyme, avec 2 demandes par minute et par modèle."],
     "desc": "De grands modèles ouverts hébergés en Europe, sans compte : 2 demandes par minute et par modèle."},
    {"id": "kilo", "name": "Kilo Gateway", "logo": "fav:kilo.ai", "free": "oui", "group": "Sans compte ni clé", "no_key": True, "keyless": True,
     "base_url": "https://ai-gateway.kilo.ai/api/v1", "signup": "", "keys": "", "docs": "https://kilo.ai/docs/gateway/authentication",
     "models": ["kilo-auto/free"], "free_suffix": ":free", "steps": ["Rien à faire : 200 demandes par heure sur les modèles gratuits.", "Ces modèles peuvent garder tes messages pour s'améliorer : évite d'y mettre des informations privées."],
     "desc": "Choisit un modèle gratuit tout seul, 200 demandes par heure. Les messages peuvent être gardés par le service."},
    {"id": "zai", "name": "Z.ai (GLM)", "logo": "fav:z.ai", "free": "oui", "group": "Gratuits pour commencer",
     "base_url": "https://api.z.ai/api/paas/v4",
     "signup": "https://z.ai/model-api", "keys": "https://z.ai/manage-apikey/apikey-list", "docs": "https://docs.z.ai",
     "models": ["glm-4.7-flash", "glm-4.5-flash", "glm-4.6v-flash", "glm-5.1", "glm-5-turbo", "glm-4.7", "glm-4.6"],
     "free_models": ["glm-4.7-flash", "glm-4.5-flash", "glm-4.6v-flash"],
     "steps": ["Crée un compte avec ton e-mail sur z.ai (pas de carte bancaire).",
               "Menu du profil → « API Keys » → « Create API Key ».",
               "Colle la clé ici : les modèles « Flash » sont gratuits (environ 1 requête par seconde)."],
     "desc": "Les GLM de Zhipu : très bons en code, modèles Flash gratuits, 128K de contexte."},
    {"id": "zai_coding", "name": "Z.ai GLM Coding Plan", "logo": "fav:z.ai", "free": "non", "group": "Abonnements code",
     "base_url": "https://api.z.ai/api/coding/paas/v4",
     "signup": "https://z.ai/subscribe", "keys": "https://z.ai/manage-apikey/apikey-list", "docs": "https://docs.z.ai/devpack/overview",
     "models": ["glm-5.3", "glm-5.3-flash", "glm-4.7"],
     "steps": ["Abonne-toi au GLM Coding Plan sur z.ai (forfait mensuel, beaucoup moins cher qu'à l'usage).",
               "Crée une clé dans « API Keys » (la même page que l'API classique).",
               "Colle-la ici : NoctysAI utilise l'adresse réservée au Coding Plan."],
     "desc": "Le forfait code de Z.ai : GLM-5.3 en illimité ou presque pour un prix fixe."},
    {"id": "openrouter", "name": "OpenRouter", "logo": "fav:openrouter.ai", "free": "oui", "group": "Gratuits pour commencer",
     "base_url": "https://openrouter.ai/api/v1",
     "signup": "https://openrouter.ai/sign-up", "keys": "https://openrouter.ai/settings/keys", "docs": "https://openrouter.ai/docs",
     "models": ["openrouter/auto", "deepseek/deepseek-chat-v3.1:free", "qwen/qwen3-coder:free", "z-ai/glm-4.5-air:free",
                "meta-llama/llama-3.3-70b-instruct:free"],
     "free_suffix": ":free",
     "steps": ["Crée un compte (Google, GitHub ou e-mail).", "Settings → Keys → « Create Key ».",
               "Colle la clé : tous les modèles dont le nom finit par « :free » sont gratuits (limites par jour)."],
     "desc": "Des centaines de modèles avec une seule clé, dont des dizaines gratuits."},
    {"id": "groq", "name": "Groq", "logo": "fav:groq.com", "free": "oui", "group": "Gratuits pour commencer",
     "base_url": "https://api.groq.com/openai/v1",
     "signup": "https://console.groq.com/login", "keys": "https://console.groq.com/keys", "docs": "https://console.groq.com/docs",
     "models": ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3-32b", "moonshotai/kimi-k2-instruct"],
     "steps": ["Crée un compte sur console.groq.com.", "API Keys → « Create API Key ».",
               "Colle la clé : offre gratuite généreuse, réponses ultra rapides."],
     "desc": "Le plus rapide (des centaines de mots par seconde), offre gratuite."},
    {"id": "gemini", "name": "Google Gemini", "logo": "si:googlegemini", "free": "oui", "group": "Gratuits pour commencer",
     "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
     "signup": "https://aistudio.google.com/", "keys": "https://aistudio.google.com/apikey", "docs": "https://ai.google.dev/gemini-api/docs/openai",
     "models": ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro"],
     "steps": ["Connecte-toi à Google AI Studio avec ton compte Google.", "« Get API key » → « Create API key ».",
               "Colle la clé : Gemini Flash est gratuit avec des limites par minute et par jour."],
     "desc": "Gemini de Google : énorme contexte, images, offre gratuite dans AI Studio."},
    {"id": "mistral", "name": "Mistral AI", "logo": "si:mistralai", "free": "oui", "group": "Gratuits pour commencer",
     "base_url": "https://api.mistral.ai/v1",
     "signup": "https://console.mistral.ai/", "keys": "https://console.mistral.ai/api-keys", "docs": "https://docs.mistral.ai",
     "models": ["mistral-large-latest", "mistral-medium-latest", "mistral-small-latest", "codestral-latest", "devstral-medium-latest"],
     "steps": ["Crée un compte sur console.mistral.ai.", "Choisis l'offre « Experiment » (gratuite, numéro de téléphone demandé).",
               "API Keys → « Create new key », puis colle-la ici."],
     "desc": "L'IA française : excellente en français, Codestral pour le code."},
    {"id": "cerebras", "name": "Cerebras", "logo": "fav:cerebras.ai", "free": "oui", "group": "Gratuits pour commencer",
     "base_url": "https://api.cerebras.ai/v1",
     "signup": "https://cloud.cerebras.ai/", "keys": "https://cloud.cerebras.ai/platform", "docs": "https://inference-docs.cerebras.ai",
     "models": ["gpt-oss-120b", "qwen-3-235b-a22b-instruct-2507", "llama-3.3-70b", "zai-glm-4.6"],
     "steps": ["Crée un compte sur cloud.cerebras.ai.", "Menu « API Keys » → génère une clé.", "Colle-la : offre gratuite, très rapide."],
     "desc": "Très grande vitesse, gros modèles ouverts, offre gratuite."},
    {"id": "nvidia", "name": "NVIDIA NIM", "logo": "si:nvidia", "free": "crédits", "group": "Gratuits pour commencer",
     "base_url": "https://integrate.api.nvidia.com/v1",
     "signup": "https://build.nvidia.com/", "keys": "https://build.nvidia.com/settings/api-keys", "docs": "https://docs.api.nvidia.com",
     "models": ["deepseek-ai/deepseek-v3.1", "qwen/qwen3-coder-480b-a35b-instruct", "moonshotai/kimi-k2-instruct",
                "meta/llama-3.3-70b-instruct", "nvidia/llama-3.3-nemotron-super-49b-v1.5"],
     "steps": ["Crée un compte NVIDIA sur build.nvidia.com.", "Ouvre un modèle → « Get API Key » (ou Settings → API Keys).",
               "Colle la clé : crédits gratuits pour essayer les plus gros modèles ouverts."],
     "desc": "Les plus gros modèles ouverts (DeepSeek, Qwen Coder 480B, Kimi) hébergés par NVIDIA."},
    {"id": "github", "name": "GitHub Models", "logo": "si:github", "free": "oui", "group": "Gratuits pour commencer",
     "base_url": "https://models.github.ai/inference",
     "signup": "https://github.com/signup", "keys": "https://github.com/settings/personal-access-tokens/new",
     "docs": "https://docs.github.com/github-models",
     "models": ["openai/gpt-4.1", "openai/gpt-4.1-mini", "deepseek/DeepSeek-V3-0324", "meta/Llama-3.3-70B-Instruct", "mistral-ai/Codestral-2501"],
     "steps": ["Un compte GitHub suffit.", "Settings → Developer settings → Personal access tokens → nouveau jeton "
               "« fine-grained » avec la permission « Models : Read ».", "Colle le jeton : gratuit avec des limites par jour."],
     "desc": "GPT-4.1, DeepSeek, Llama… gratuits avec ton compte GitHub (limites par jour)."},
    {"id": "opencode", "name": "OpenCode Zen", "logo": "fav:opencode.ai", "free": "oui", "group": "Gratuits pour commencer",
     "base_url": "https://opencode.ai/zen/v1",
     "signup": "https://opencode.ai/auth", "keys": "https://opencode.ai/auth", "docs": "https://opencode.ai/docs/zen",
     "models": ["grok-code", "qwen3-coder", "kimi-k2", "glm-4.6"],
     "steps": ["Connecte-toi sur opencode.ai (GitHub ou Google).", "Crée une clé API dans ton espace Zen.",
               "Colle-la : modèles de code choisis et testés, certains gratuits en promotion."],
     "desc": "Une sélection de modèles de code testés par l'équipe d'OpenCode, certains gratuits."},
    {"id": "huggingface", "name": "Hugging Face", "logo": "si:huggingface", "free": "crédits", "group": "Gratuits pour commencer",
     "base_url": "https://router.huggingface.co/v1",
     "signup": "https://huggingface.co/join", "keys": "https://huggingface.co/settings/tokens", "docs": "https://huggingface.co/docs/inference-providers",
     "models": ["openai/gpt-oss-120b", "Qwen/Qwen3-Coder-480B-A35B-Instruct", "deepseek-ai/DeepSeek-V3.1", "moonshotai/Kimi-K2-Instruct"],
     "steps": ["Crée un compte Hugging Face.", "Settings → Access Tokens → nouveau jeton « Read » (ou « Inference »).",
               "Colle-le : petits crédits gratuits chaque mois."],
     "desc": "Des milliers de modèles ouverts via les fournisseurs partenaires de Hugging Face."},
    {"id": "sambanova", "name": "SambaNova", "logo": "fav:sambanova.ai", "free": "oui", "group": "Gratuits pour commencer",
     "base_url": "https://api.sambanova.ai/v1",
     "signup": "https://cloud.sambanova.ai/", "keys": "https://cloud.sambanova.ai/apis", "docs": "https://docs.sambanova.ai",
     "models": ["DeepSeek-V3.1", "Meta-Llama-3.3-70B-Instruct", "Qwen3-32B", "gpt-oss-120b"],
     "steps": ["Crée un compte sur cloud.sambanova.ai.", "« APIs » → génère une clé.", "Colle-la : offre gratuite, très rapide."],
     "desc": "Très rapide sur les grands modèles ouverts, offre gratuite."},
    {"id": "deepseek", "name": "DeepSeek", "logo": "fav:deepseek.com", "free": "non", "group": "Payants (à l'usage)",
     "base_url": "https://api.deepseek.com/v1",
     "signup": "https://platform.deepseek.com/sign_up", "keys": "https://platform.deepseek.com/api_keys", "docs": "https://api-docs.deepseek.com",
     "models": ["deepseek-chat", "deepseek-reasoner"],
     "steps": ["Crée un compte sur platform.deepseek.com.", "Ajoute quelques euros de crédit (très bon marché).", "API Keys → « Create new API key »."],
     "desc": "Excellent rapport qualité/prix, très bon en code et en raisonnement."},
    {"id": "openai", "name": "OpenAI", "logo": "lobe:openai|si:openai", "free": "non", "group": "Payants (à l'usage)",
     "base_url": "https://api.openai.com/v1",
     "signup": "https://platform.openai.com/signup", "keys": "https://platform.openai.com/api-keys", "docs": "https://platform.openai.com/docs",
     "models": ["gpt-5", "gpt-5-mini", "gpt-5-nano", "gpt-4.1", "o4-mini"],
     "steps": ["Crée un compte sur platform.openai.com.", "Billing → ajoute un moyen de paiement et du crédit.", "API keys → « Create new secret key »."],
     "desc": "Les modèles GPT d'OpenAI."},
    {"id": "anthropic", "name": "Anthropic (Claude)", "logo": "lobe:claude|si:anthropic", "free": "non", "group": "Payants (à l'usage)",
     "base_url": "https://api.anthropic.com/v1",
     "signup": "https://console.anthropic.com/", "keys": "https://console.anthropic.com/settings/keys", "docs": "https://docs.claude.com",
     "models": ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"],
     "steps": ["Crée un compte sur console.anthropic.com.", "Plans & Billing → ajoute du crédit.", "API Keys → « Create Key »."],
     "desc": "Les modèles Claude d'Anthropic (point d'accès compatible OpenAI)."},
    {"id": "xai", "name": "xAI (Grok)", "logo": "fav:x.ai", "free": "non", "group": "Payants (à l'usage)",
     "base_url": "https://api.x.ai/v1",
     "signup": "https://accounts.x.ai/sign-up", "keys": "https://console.x.ai", "docs": "https://docs.x.ai",
     "models": ["grok-4", "grok-code-fast-1", "grok-3-mini"],
     "steps": ["Crée un compte xAI.", "Console → API Keys → « Create API Key ».", "Ajoute du crédit si demandé."],
     "desc": "Les modèles Grok, dont Grok Code Fast pour programmer."},
    {"id": "together", "name": "Together AI", "logo": "fav:together.ai", "free": "crédits", "group": "Payants (à l'usage)",
     "base_url": "https://api.together.xyz/v1",
     "signup": "https://api.together.ai/signup", "keys": "https://api.together.ai/settings/api-keys", "docs": "https://docs.together.ai",
     "models": ["meta-llama/Llama-3.3-70B-Instruct-Turbo-Free", "Qwen/Qwen3-Coder-480B-A35B-Instruct-FP8", "deepseek-ai/DeepSeek-V3"],
     "steps": ["Crée un compte Together.", "Settings → API Keys.", "Colle la clé (un modèle Llama « Free » est gratuit)."],
     "desc": "Nombreux modèles ouverts, dont un Llama 70B gratuit."},
    {"id": "moonshot", "name": "Moonshot (Kimi)", "logo": "fav:moonshot.ai", "free": "non", "group": "Payants (à l'usage)",
     "base_url": "https://api.moonshot.ai/v1",
     "signup": "https://platform.moonshot.ai/", "keys": "https://platform.moonshot.ai/console/api-keys", "docs": "https://platform.moonshot.ai/docs",
     "models": ["kimi-k2-0905-preview", "kimi-k2-turbo-preview", "kimi-latest"],
     "steps": ["Crée un compte sur platform.moonshot.ai.", "Ajoute du crédit.", "Console → API Keys."],
     "desc": "Kimi K2 : très fort en agents et en code."},
    {"id": "qwen", "name": "Alibaba Qwen (DashScope)", "logo": "lobe:qwen|fav:qwen.ai", "free": "crédits", "group": "Payants (à l'usage)",
     "base_url": "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
     "signup": "https://www.alibabacloud.com/en/product/modelstudio", "keys": "https://modelstudio.console.alibabacloud.com/?tab=playground#/api-key",
     "docs": "https://www.alibabacloud.com/help/en/model-studio",
     "models": ["qwen3-coder-plus", "qwen-max", "qwen-plus", "qwen-turbo"],
     "steps": ["Crée un compte Alibaba Cloud (international).", "Model Studio → active le service (quota gratuit à l'ouverture).",
               "API Key → crée une clé et colle-la ici."],
     "desc": "Les Qwen officiels d'Alibaba, dont Qwen3 Coder Plus."},
    {"id": "perplexity", "name": "Perplexity", "logo": "si:perplexity", "free": "non", "group": "Payants (à l'usage)",
     "base_url": "https://api.perplexity.ai",
     "signup": "https://www.perplexity.ai/", "keys": "https://www.perplexity.ai/settings/api", "docs": "https://docs.perplexity.ai",
     "models": ["sonar", "sonar-pro", "sonar-reasoning-pro"],
     "steps": ["Crée un compte Perplexity.", "Settings → API → ajoute du crédit.", "Génère une clé et colle-la."],
     "desc": "Modèles « Sonar » qui cherchent sur le web en direct et citent leurs sources."},
    {"id": "lmstudio", "name": "LM Studio (sur ce PC)", "logo": "fav:lmstudio.ai", "free": "oui", "group": "Sur ton réseau",
     "base_url": "http://127.0.0.1:1234/v1", "no_key": True,
     "signup": "https://lmstudio.ai/", "keys": "", "docs": "https://lmstudio.ai/docs/app/api",
     "models": [],
     "steps": ["Installe LM Studio et télécharge un modèle.", "Onglet « Developer » → « Start Server ».", "Clique sur « Tester » : aucune clé n'est nécessaire."],
     "desc": "Utilise les modèles de LM Studio en plus de ceux d'Ollama."},
]
BY_ID = {p["id"]: p for p in PROVIDERS}


class ApiModels:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()
        self._models_meta: dict = {}
        self._models_cache: dict[str, tuple[float, list[str]]] = {}

    # ---------- stockage ----------
    def _load(self) -> dict:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return {"providers": {}, "custom": []}

    def _save(self, data: dict):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")

    def provider(self, pid: str) -> dict | None:
        if pid in BY_ID:
            return BY_ID[pid]
        return next((c for c in self._load().get("custom", []) if c["id"] == pid), None)

    def all_providers(self) -> list[dict]:
        return PROVIDERS + self._load().get("custom", [])

    def _key(self, pid: str) -> str:
        p = self._load()["providers"].get(pid) or {}
        try:
            return unseal(p.get("key", "")) if p.get("key") else ""
        except Exception:
            return ""

    def set_key(self, pid: str, key: str) -> str:
        if not self.provider(pid):
            return "Fournisseur inconnu."
        key = (key or "").strip()
        with self._lock:
            data = self._load()
            entry = data["providers"].setdefault(pid, {})
            if key:
                entry["key"] = seal(key)
                entry["added"] = time.time()
            else:
                entry.pop("key", None)
            entry["enabled"] = bool(key) or bool(self.provider(pid).get("no_key"))
            self._save(data)
        self._models_cache.pop(pid, None)
        return "Clé enregistrée (chiffrée sur ce PC)." if key else "Clé retirée."

    def add_custom(self, name: str, base_url: str) -> dict:
        base_url = (base_url or "").strip().rstrip("/")
        if not base_url.startswith(("http://", "https://")):
            return {"error": "L'adresse doit commencer par http:// ou https://"}
        pid = "c_" + "".join(ch for ch in (name or "api").lower() if ch.isalnum())[:20]
        with self._lock:
            data = self._load()
            data["custom"] = [c for c in data.get("custom", []) if c["id"] != pid] + [{
                "id": pid, "name": name or base_url, "logo": "", "free": "?", "group": "Mes API", "base_url": base_url,
                "signup": "", "keys": "", "docs": "", "models": [], "steps": [], "desc": "API compatible OpenAI ajoutée par toi."}]
            self._save(data)
        return {"result": "API ajoutée.", "id": pid}

    def public(self) -> list[dict]:
        data = self._load()["providers"]
        out = []
        for p in self.all_providers():
            st = data.get(p["id"], {})
            out.append({**{k: v for k, v in p.items()}, "has_key": bool(st.get("key")) or bool(p.get("no_key")),
                        "enabled": self.allowed(p["id"]) if p.get("keyless") else bool(st.get("enabled")), "tested": st.get("tested"), "test_ok": st.get("test_ok"),
                        "models_live": (self._models_cache.get(p["id"]) or (0, None))[1]})
        return out

    # ---------- en ligne automatique (sans clé) ----------
    def mode(self) -> str:
        """Ton accord : « tout », « eu » (OVHcloud seulement), « non », ou vide tant que la question n'a pas été posée."""
        return str(self._load().get("en_ligne") or "")

    def set_mode(self, mode: str) -> str:
        if mode not in ("tout", "eu", "non", ""):
            return self.mode()
        with self._lock:
            data = self._load()
            data["en_ligne"] = mode
            self._save(data)
        return mode

    def allowed(self, pid: str) -> bool:
        return self.mode() in (("tout",) if pid == "kilo" else ("tout", "eu"))

    _cool: dict = {}      # « fournisseur:modèle » → heure à partir de laquelle on peut le redemander
    FREE_FIRST = ("groq", "cerebras", "gemini", "mistral", "openrouter", "zai", "sambanova", "nvidia", "github")
    _RANK = [r"gpt-oss-120b", r"qwen3\.\d.*(397|235|122)b", r"llama-3[._]3-70b", r"qwen3.*(27|32|30|35)b", r"mistral-small", r"gpt-oss-20b", r"qwen3.*9b", r"llama"]
    _NOT_CHAT = r"embed|bge|whisper|guard|tts|stable|diffusion|sdxl|-vl|ocr|rerank|coder|moderation"

    async def _chain(self) -> list[tuple[str, str]]:
        """Dans l'ordre : tes propres clés gratuites (rapides), puis les services sans compte. Jamais une clé payante."""
        import re
        st, out = self._load()["providers"], []
        for pid in self.FREE_FIRST:
            p, s = self.provider(pid), st.get(pid) or {}
            if p and p.get("free") == "oui" and s.get("key") and s.get("test_ok") is not False:
                out += [(pid, m) for m in (p.get("free_models") or [x for x in p["models"] if not p.get("free_suffix") or x.endswith(p["free_suffix"])])[:2]]
        live = [n for n in await self.list_remote("ovh") if not re.search(self._NOT_CHAT, n, re.I)] or BY_ID["ovh"]["models"]
        rank = lambda n: next((i for i, r in enumerate(self._RANK) if re.search(r, n, re.I)), 99)  # noqa: E731
        out += [("ovh", n) for n in sorted(live, key=rank)[:6]]
        if self.allowed("kilo"):
            # Kilo choisit un modèle gratuit au hasard, et certains rendent une réponse vide : deux autres, nommés, puis un dernier essai
            more = [n for n in await self.list_remote("kilo") if n.endswith(":free") and not re.search(self._NOT_CHAT, n, re.I)]
            out += [("kilo", "kilo-auto/free"), *(("kilo", n) for n in sorted(more, key=rank)[:2]), ("kilo", "kilo-auto/free")]
        return out

    async def _stream_auto(self, messages, options, think, on_thinking):
        if not self.allowed("auto"):
            raise RuntimeError("Le mode en ligne automatique n'est pas activé : Modèles → Par API.")
        errors, now, chain = [], time.time(), await self._chain()
        ready = [c for c in chain if self._cool.get(":".join(c), 0) <= now] or sorted(chain, key=lambda c: self._cool.get(":".join(c), 0))[:1]
        for pid, model in ready:
            started = False
            try:
                async for chunk in self.stream(pid, model, messages, options, think, on_thinking):
                    if chunk:
                        started = True
                        self.last_auto = (self.provider(pid)["name"], model)
                    yield chunk
                if started:
                    return
                errors.append(f"{model} : réponse vide")
            except (RuntimeError, httpx.HTTPError) as e:
                if started:
                    raise RuntimeError(f"La réponse en ligne a été coupée ({e}).") from e
                errors.append(str(e)[:160] or type(e).__name__)
            self._cool[f"{pid}:{model}"] = time.time() + 40
        raise RuntimeError("Aucun service gratuit en ligne ne répond pour l'instant (ils limitent le nombre de demandes). Réessaie dans une minute, "
                           "ou ajoute une clé gratuite dans Modèles → Par API. " + (errors[-1] if errors else ""))

    last_auto: tuple = ("", "")

    # ---------- appels ----------
    def _headers(self, pid: str) -> dict:
        h = {"Content-Type": "application/json"}
        key = self._key(pid)
        if key:
            h["Authorization"] = f"Bearer {key}"
        if pid == "openrouter":
            h["HTTP-Referer"] = "https://github.com/noctysai"
            h["X-Title"] = "NoctysAI"
        if pid == "anthropic" and key:
            h["x-api-key"] = key
            h["anthropic-version"] = "2023-06-01"
        return h

    async def list_remote(self, pid: str) -> list[str]:
        p = self.provider(pid)
        if not p or pid == "auto":
            return list((p or {}).get("models") or [])
        at, cached = self._models_cache.get(pid, (0, None))
        if cached is not None and time.time() - at < 600:
            return cached
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                r = await client.get(p["base_url"] + "/models", headers=self._headers(pid))
                r.raise_for_status()
                data = r.json()
            items = data.get("data") if isinstance(data, dict) else data
            names = sorted({(m.get("id") or m.get("name") or "").removeprefix("models/") for m in items or [] if isinstance(m, dict)} - {""})
            meta = {}
            for m in items or []:
                if not isinstance(m, dict):
                    continue
                mid = (m.get("id") or m.get("name") or "").removeprefix("models/")
                ctx = m.get("context_length") or m.get("context_window") or m.get("inputTokenLimit") or (m.get("top_provider") or {}).get("context_length")
                price = m.get("pricing") or {}
                try:
                    free = price and float(price.get("prompt", 1) or 0) == 0 and float(price.get("completion", 1) or 0) == 0
                except (TypeError, ValueError):
                    free = False
                meta[mid] = {"ctx": int(ctx) if str(ctx or "").isdigit() else None, "free": bool(free),
                             "desc": str(m.get("description") or "")[:300]}
            self._models_meta[pid] = meta
        except Exception:
            names = []
        self._models_cache[pid] = (time.time(), names)
        return names

    async def test(self, pid: str, model: str = "") -> dict:
        p = self.provider(pid)
        if not p:
            return {"error": "Fournisseur inconnu."}
        if not self._key(pid) and not p.get("no_key"):
            return {"error": "Colle d'abord ta clé."}
        model = model or (p.get("free_models") or p.get("models") or [""])[0]
        if not model:
            names = await self.list_remote(pid)
            model = names[0] if names else ""
        t0 = time.time()
        try:
            text = ""
            async for chunk in self.stream(pid, model, [{"role": "user", "content": "Réponds juste : OK"}], {"num_predict": 8}):
                text += chunk
            by = f"{self.last_auto[1]} ({self.last_auto[0]})" if pid == "auto" else model
            ok, msg = True, f"Ça marche : « {text.strip()[:40] or 'OK'} » en {time.time() - t0:.1f} s avec {by}."
        except Exception as e:  # noqa: BLE001
            ok, msg = False, str(e)[:300]
        with self._lock:
            data = self._load()
            st = data["providers"].setdefault(pid, {})
            st.update(tested=time.time(), test_ok=ok, enabled=ok)
            self._save(data)
        return {"result": msg} if ok else {"error": msg}

    @staticmethod
    def _convert(messages: list[dict]) -> list[dict]:
        """Messages Ollama → format OpenAI (images en parties « image_url »)."""
        out = []
        for m in messages:
            imgs = m.get("images") or []
            if imgs:
                parts = [{"type": "text", "text": m.get("content") or ""}] + [
                    {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b}"}} for b in imgs]
                out.append({"role": m["role"], "content": parts})
            else:
                out.append({"role": m["role"], "content": m.get("content") or ""})
        return out

    async def stream(self, pid: str, model: str, messages: list[dict], options: dict | None = None,
                     think: bool | None = None, on_thinking=None):
        p = self.provider(pid)
        if not p:
            raise RuntimeError(f"Fournisseur d'API inconnu : {pid}")
        if pid == "auto":
            async for chunk in self._stream_auto(messages, options, think, on_thinking):
                yield chunk
            return
        if p.get("keyless") and not self.allowed(pid):
            raise RuntimeError(f"{p['name']} : active d'abord le mode en ligne (Modèles → Par API).")
        if not self._key(pid) and not p.get("no_key"):
            raise RuntimeError(f"Pas de clé pour {p['name']} : onglet Modèles → Par API.")
        options = options or {}
        body = {"model": model, "messages": self._convert(messages), "stream": True}
        if options.get("temperature") is not None:
            body["temperature"] = options["temperature"]
        if int(options.get("num_predict") or 0) > 0:
            body["max_tokens"] = int(options["num_predict"])
        # top_p et seed sont standard dans l'API OpenAI ; le reste (top_k, min_p…) est propre à Ollama
        if options.get("top_p") is not None:
            body["top_p"] = float(options["top_p"])
        if options.get("seed") is not None:
            body["seed"] = int(options["seed"])
        async with httpx.AsyncClient(timeout=httpx.Timeout(300, connect=20)) as client:
            async with client.stream("POST", p["base_url"] + "/chat/completions", headers=self._headers(pid), json=body) as r:
                if r.status_code >= 400:
                    raw = (await r.aread()).decode("utf-8", "replace")
                    raise RuntimeError(self._explain(p, r.status_code, raw))
                async for line in r.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        obj = json.loads(data)
                    except ValueError:
                        continue
                    if obj.get("error"):
                        raise RuntimeError(f"{p['name']} : {obj['error'].get('message') if isinstance(obj['error'], dict) else obj['error']}")
                    for ch in obj.get("choices") or []:
                        delta = ch.get("delta") or {}
                        reasoning = delta.get("reasoning_content") or delta.get("reasoning")
                        if reasoning and on_thinking:
                            await on_thinking(reasoning)
                        if delta.get("content"):
                            yield delta["content"]

    @staticmethod
    def _explain(p: dict, status: int, raw: str) -> str:
        try:
            msg = json.loads(raw).get("error")
            msg = msg.get("message") if isinstance(msg, dict) else msg
        except Exception:
            msg = raw[:200]
        hint = {401: "clé refusée : vérifie-la (onglet Modèles → Par API)",
                402: "crédit épuisé : recharge ton compte ou choisis un modèle gratuit",
                403: "accès refusé à ce modèle avec cette clé",
                404: "modèle introuvable chez ce fournisseur",
                429: "trop de demandes (limite gratuite atteinte) : attends un peu ou change de modèle"}.get(status, "")
        return f"{p['name']} a refusé (HTTP {status}{' : ' + hint if hint else ''}). {msg or ''}".strip()



# ---------------------------------------------------------------- « non censuré »
# 2 = explicitement sans refus (abliterated, uncensored, Dolphin, Venice…) ; 1 = familles connues pour refuser peu
# (Hermes, Grok, Magnum…) ; 0 = modèle standard. Basé sur le nom et la description publiés par le fournisseur.
import re as _re
_UNC2 = _re.compile(r"uncensor|abliterat|dolphin|venice|lexi|amoral|unfiltered|unaligned|nsfw|josiefied|tiger-gemma|"
                    r"wizard-?vicuna|samantha|lumimaid|noromaid|euryale|stheno|cydonia|rocinante|mythomax|anubis|fimbulvetr", _re.I)
_UNC1 = _re.compile(r"hermes|nous|grok|magnum|midnight|celeste|eva-|sao10k|thedrummer|anthracite|mancer|neversleep|"
                    r"undi95|gryphe|sophosympatheia|inflatebot|mistral-nemo|qwq|deepseek-r1|kimi|glm-4", _re.I)


def uncensored_level(model_id: str, desc: str = "") -> int:
    text = f"{model_id} {desc}"
    if _UNC2.search(text):
        return 2
    if _UNC1.search(model_id):
        return 1
    return 0



# ---------------------------------------------------------------- reconnaître une clé
# Formats publics des clés : sert à repérer une clé collée (presse-papiers) ou affichée sur une page, et à savoir
# de quel fournisseur elle vient. Du plus spécifique au plus générique.
KEY_PATTERNS = [
    ("openrouter", r"sk-or-v1-[a-f0-9]{48,72}"),
    ("anthropic", r"sk-ant-[A-Za-z0-9_\-]{60,}"),
    ("groq", r"gsk_[A-Za-z0-9]{40,60}"),
    ("gemini", r"AIza[0-9A-Za-z_\-]{35}"),
    ("cerebras", r"csk-[a-z0-9]{40,64}"),
    ("nvidia", r"nvapi-[A-Za-z0-9_\-]{40,80}"),
    ("github", r"github_pat_[A-Za-z0-9_]{60,100}|ghp_[A-Za-z0-9]{36}"),
    ("huggingface", r"hf_[A-Za-z0-9]{30,40}"),
    ("xai", r"xai-[A-Za-z0-9]{40,90}"),
    ("perplexity", r"pplx-[A-Za-z0-9]{40,60}"),
    ("together", r"tgp_v1_[A-Za-z0-9_\-]{30,60}"),
    ("zai", r"[a-f0-9]{32}\.[A-Za-z0-9]{16}"),
    ("openai", r"sk-(?:proj|svcacct|admin)-[A-Za-z0-9_\-]{40,200}"),
    ("deepseek", r"sk-[a-f0-9]{32}"),
    ("moonshot", r"sk-[A-Za-z0-9]{40,60}"),
    ("mistral", r"(?<![A-Za-z0-9])[A-Za-z0-9]{32}(?![A-Za-z0-9])"),
]


def detect_keys(text: str, provider: str | None = None) -> list[tuple[str, str]]:
    """[(fournisseur, clé)] trouvées dans un texte. Avec provider : seulement ce fournisseur (et l'ordre de la page)."""
    found, seen = [], set()
    for pid, pat in KEY_PATTERNS:
        if provider and pid != provider and not (provider == "zai_coding" and pid == "zai"):
            continue
        for m in _re.finditer(pat, text or ""):
            k = m.group(0)
            if k in seen:
                continue
            if pid == "mistral" and not provider:   # 32 caractères quelconques : trop vague sans indice
                continue
            seen.add(k)
            found.append((provider or pid, k))
    if provider and not found:                     # clé d'un format inconnu : un long jeton isolé
        for m in _re.finditer(r"(?<![\w-])[A-Za-z0-9_\-\.]{28,200}(?![\w-])", text or ""):
            k = m.group(0)
            if sum(c.isdigit() for c in k) >= 4 and sum(c.isalpha() for c in k) >= 8 and k not in seen:
                found.append((provider, k))
                break
    return found


def mask(key: str) -> str:
    return (key[:6] + "…" + key[-4:]) if len(key) > 14 else "••••"
