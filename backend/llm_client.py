"""Connexion au moteur d'inférence local (Ollama)."""
import httpx
import asyncio
import contextvars
import json
import re
import time

from tool_docs import call_text

_NET_ERRORS = tuple(getattr(httpx, n) for n in ("RemoteProtocolError", "ReadError") if hasattr(httpx, n)) or (OSError,)


MODEL_OVERRIDE: contextvars.ContextVar = contextvars.ContextVar("noctys_modele", default="")      # modèle propre à une tâche (défis)


class _EngineCrash(Exception):
    """Le processus du modèle s'est arrêté (mémoire insuffisante, pilote, version d'Ollama)."""


class _TooLong(Exception):
    """Ollama refuse : la conversation dépasse la mémoire de travail du modèle."""


class _ThoughtEnough(Exception):
    """La réflexion a dépassé sa limite : on passe à la réponse."""


class _BadCall(Exception):
    """Ollama lit lui-même les appels d'outils de certains modèles et rend une erreur quand l'un d'eux est mal formé (« XML syntax error… unexpected EOF »).
    Ce n'est pas un plantage du moteur, même si le message contient « EOF »."""


BAD_CALL = re.compile(r"xml syntax|(pars\w*|decod\w*|invalid|unmarshal\w*).{0,40}(tool|function|call)|(tool|function)[ _-]?call.{0,40}(pars|fail|invalid|malform)", re.I)


def est_tokens(text: str) -> int:
    """Estimation rapide et prudente (≈ 3,2 caractères par token en français et en code)."""
    return int(len(text or "") / 3.2) + 4


def _msg_tokens(m: dict) -> int:
    return est_tokens(m.get("content") or "") + 600 * len(m.get("images") or [])


def fit_messages(messages: list[dict], ctx: int, reserve: int = 1536) -> list[dict]:
    """Garde la conversation dans la mémoire de travail : le prompt système et le dernier message restent
    entiers ; les longs résultats d'outils anciens sont raccourcis, puis les plus vieux échanges retirés."""
    budget = max(512, ctx - reserve)
    pin = next((i for i, m in enumerate(messages) if m.get("_pin")), -1)      # la demande en cours (ou l'objectif d'une tâche) : jamais retirée
    msgs = [dict(m) for m in messages]
    ask = msgs[pin] if pin >= 0 else None
    total = sum(_msg_tokens(m) for m in msgs)
    if total <= budget:
        return msgs
    # 1. Raccourcir les longs messages anciens (sorties d'outils, pages web…) sauf système et dernier
    for m in msgs[1:-2]:
        if total <= budget:
            break
        c = m.get("content") or ""
        if len(c) > 1600:
            short = c[:900] + "\n[… raccourci pour tenir dans la mémoire du modèle …]\n" + c[-500:]
            total -= est_tokens(c) - est_tokens(short)
            m["content"] = short
    # 2. Retirer les plus vieux échanges
    head = [m for m in msgs[:1] if m.get("role") == "system"]
    body = msgs[len(head):]
    while total > budget and len(body) > 1:
        i = next((k for k, m in enumerate(body[:-1]) if m is not ask), None)
        if i is None:
            break
        total -= _msg_tokens(body.pop(i))
    if head and len(messages) - len(head) > len(body):
        note = {"role": "system", "content": "(Les messages les plus anciens de cette conversation ont été retirés pour tenir "
                                             "dans la mémoire du modèle.)"}
        body.insert(0, note)
    # 3. Dernier recours : couper le dernier message lui-même
    if total > budget and body:
        last = body[-1]
        keep = max(400, int((budget - sum(_msg_tokens(m) for m in head)) * 3.2))
        c = last.get("content") or ""
        if len(c) > keep:
            last["content"] = c[:keep // 2] + "\n[… coupé …]\n" + c[-keep // 2:]
    return head + body


def looping(text: str) -> int:
    """Un petit modèle peut répéter la même phrase jusqu'à remplir sa mémoire. Longueur à retirer quand la fin du texte n'est plus qu'une
    répétition (on garde le premier exemplaire), 0 sinon. Les courtes suites (tirets, « 0, 0, 0 ») ont droit à plus de longueur : c'est souvent voulu."""
    tail = text[-3000:]
    for p in range(1, 341):
        need = max(8 * p, 600)
        need -= need % p
        if need > len(tail) or tail[-need + p:] != tail[-need:-p]:
            continue
        while need + p <= len(tail) and tail[-need - p:-need] == tail[-p:]:
            need += p
        return need - p if p >= 8 or need >= 1500 else 0
    return 0


def unloop(text: str, extra: int) -> str:
    """Le texte sans ses répétitions, terminé par la ponctuation de sa dernière phrase."""
    cut = len(text) - extra
    m = re.match(r"\s*[.!?…»)]+", text[cut:])
    return text[:cut + (m.end() if m else 0)].rstrip()


class LLMClient:
    def __init__(self, base_url: str, model: str, temperature: float = 0.7, models: dict | None = None,
                 performance: dict | None = None, think: bool | None = None,
                 think_in_tasks: bool | None = None, keep_alive: str | None = None):
        self.base_url = base_url.rstrip("/")
        self.model = model  # modèle par défaut ("general")
        self.temperature = temperature
        # Routage multi-modèles optionnel, ex: {"general": "...", "coder": "...", "vision": "...", "embedding": "..."}
        self.models = models or {"general": model}
        self.active_role = "general"
        # Réglages de performance Ollama (num_ctx, num_gpu, num_thread, num_predict...), calibrés
        # dans config.yaml pour le matériel de l'utilisateur. Voir la doc Ollama "Modelfile parameters".
        self.performance = performance or {}
        # Raisonnement interne (« thinking ») des modèles qui le proposent, comme Qwen 3.6.
        # None = comportement par défaut du modèle ; les modèles sans thinking sont détectés tout seuls.
        self.think = think
        self.think_in_tasks = think_in_tasks
        self.keep_alive = keep_alive
        self._no_think_models: set[str] = set()
        self.sampling: dict = {}   # top_p, top_k, repeat_penalty, min_p, seed choisis dans les Réglages (sinon automatique)
        self.last_stats: dict | None = None  # vitesse de la dernière génération (rempli par stream_chat)
        # Réglages officiels propres à certains modèles (repérés par un morceau de leur nom), appliqués
        # par-dessus les réglages généraux. Ex. : Qwen 3.8 est évalué par Qwen à température 1.0.
        self.presets: dict[str, dict] = {}
        # Contexte qui a marché après un plantage du moteur (mémoire insuffisante) : réutilisé ensuite
        self.ctx_limit: dict[str, int] = {}
        self.api_models = None   # modèles en ligne (tools/api_models.py), branché par main.py
        self.on_engine_crash = None   # relance d'Ollama avec des réglages mémoire sûrs (branché par main.py)
        self.fallback_picker = None   # modèle plus léger installé qui prend le relais (branché par main.py)
        self._fallback: dict[str, tuple[str, float]] = {}   # modèle qui plante → (secours, jusqu'à quand)
        self.gpu_limit: dict[str, int] = {}
        self.batch_limit: dict[str, int] = {}
        self.memory_probe = None   # état de la RAM et de la carte graphique au moment d'un plantage (main.py)
        self.on_final_crash = None   # carte d'aide dans la conversation quand rien n'a marché (main.py)   # couches sur la carte graphique quand le modèle entier ne tient pas
        self.ctx_path = None    # fichier où ces limites sont gardées d'un lancement à l'autre
        self.on_recover = None  # callback(texte) : prévient l'interface qu'on a réduit la mémoire de travail

    TOO_LONG_MARKERS = ("longer than the context", "context length", "exceeds the context", "too long")
    CRASH_MARKERS = ("eof", "runner process has terminated", "unexpectedly stopped", "exit status", "out of memory",
                     "cuda error", "unable to allocate", "failed to allocate", "connection reset", "server disconnected")

    @classmethod
    def is_crash(cls, message: str) -> bool:
        low = str(message).lower()
        return any(m in low for m in cls.CRASH_MARKERS)

    def resolve_model(self, role: str | None = None) -> str:
        role = role or self.active_role
        if role not in ("vision", "embedding") and MODEL_OVERRIDE.get():
            return MODEL_OVERRIDE.get()
        return self.models.get(role, self.model)

    def set_active_role(self, role: str) -> str:
        self._fallback.clear()   # choix explicite : on redonne sa chance au modèle choisi
        if role not in self.models:
            return f"Rôle de modèle inconnu : {role}. Rôles disponibles : {list(self.models.keys())}"
        self.active_role = role
        return f"Modèle actif changé pour le rôle '{role}' ({self.models[role]})."

    def preset_for(self, model: str | None) -> dict:
        name = (model or "").lower()
        for key, opts in self.presets.items():
            if key.lower() in name:
                return dict(opts)
        return {}

    def _options(self, overrides: dict | None = None, model: str | None = None) -> dict:
        # Les réglages d'échantillonnage choisis par l'utilisateur passent après les valeurs conseillées du modèle
        opts = {"temperature": self.temperature, **self.performance, **self.preset_for(model), **(self.sampling or {})}
        if overrides:
            opts.update(overrides)
        lim = self.ctx_limit.get(model or "")
        if lim and int(opts.get("num_ctx") or 0) > lim:
            opts["num_ctx"] = lim
        if self.batch_limit.get(model or ""):
            opts["num_batch"] = self.batch_limit[model]
        return opts

    def pick_role_for_message(self, text: str) -> str:
        """Routage automatique vers le bon modèle selon le contenu du message, SANS appel
        supplémentaire au LLM (donc sans coût de latence) — une heuristique simple sur des
        mots-clés/motifs suffit pour la grande majorité des cas."""
        code_markers = ("```", "def ", "class ", "function ", "import ", "traceback", "stack trace",
                        "error:", "exception", ".py", ".js", ".ts", ".java", ".cpp", "npm ", "pip ",
                        "compile", "syntax error", "null pointer", "segfault")
        lowered = text.lower()
        if "coder" in self.models and any(marker in lowered for marker in code_markers):
            return "coder"
        return "general"

    async def stream_chat(self, messages: list[dict], model: str | None = None, options_override: dict | None = None,
                          think: bool | None = None, on_thinking=None, _stage: int = 0, think_limit: int = 40000, note: dict | None = None):
        """Stream la réponse du modèle token par token (async generator).
        note["loop"] : nombre de caractères répétés à la fin, quand la génération a été arrêtée parce qu'elle tournait en rond.
        on_thinking(texte) reçoit en direct le raisonnement interne du modèle, s'il en a un : champ « thinking »
        d'Ollama, « reasoning » des API, ou texte entre <think>…</think> écrit dans la réponse (modèles
        « abliterated », distillations R1…). Ce texte-là est retiré de la réponse et envoyé à on_thinking."""
        if _stage:
            async for c in self._stream_chat_raw(messages, model, options_override, think, on_thinking, _stage):
                yield c
            return
        name = model or self.resolve_model()
        if think and on_thinking and not name.startswith("api:") and name in self._no_think_models and messages:
            # Modèle sans réflexion native : on lui demande d'écrire la sienne entre balises, pour qu'elle s'affiche
            messages = list(messages)
            first = dict(messages[0])
            if first.get("role") == "system":
                first["content"] = str(first.get("content", "")) + THINK_TAG_HINT
                messages[0] = first
        split = ThinkSplitter()
        written = said = False
        notes: list[str] = []

        async def thinking(text):
            """La réflexion en direct, avec une limite : un petit modèle peut tourner en rond pendant des minutes sans jamais répondre."""
            notes.append(text)
            if on_thinking:
                await on_thinking(text)
            if think_limit and sum(map(len, notes)) > think_limit:
                raise _ThoughtEnough()
        enough = bad_call = False
        tail, fresh, raw = "", 0, self._stream_chat_raw(messages, model, options_override, think, thinking, 0)
        try:
            async for c in raw:
                written = written or bool(c)
                answer, thought = split.feed(c)
                if thought:
                    await thinking(thought)
                if answer:
                    said = said or bool(answer.strip())
                    yield answer
                    tail, fresh = (tail + answer)[-3000:], fresh + len(answer)
                    if fresh >= 240:
                        fresh, extra = 0, looping(tail)
                        if extra:
                            if note is not None:
                                note["loop"] = extra
                            await raw.aclose()      # coupe la génération côté Ollama
                            return
        except _ThoughtEnough:
            enough = True
        except _BadCall:
            enough = True
            notes[:] = []
            bad_call = True
        except RuntimeError as e:
            # Le moteur local ne peut pas répondre. Dans une conversation (jamais pour un défi ou une tâche de fond), le mode en ligne
            # prend le relais si tu l'as accepté ; sinon une carte te pose la question.
            if written or name.startswith("api:") or not on_thinking or not self.online_rescue or MODEL_OVERRIDE.get():
                raise
            if not await self.online_rescue(str(e)):
                raise
            async for c in self._stream_chat_raw(messages, "api:auto:meilleur", options_override, think, on_thinking, 0):
                yield c
            return
        answer, thought = split.flush() if not enough else ("", "")
        if thought and on_thinking:
            await on_thinking(thought)
        if answer:
            said = said or bool(answer.strip())
            yield answer
        if (said and not bad_call) or not messages:
            return
        # Il a réfléchi sans conclure, ou n'a rien écrit du tout : un seul nouvel essai, sans réflexion, avec ses notes sous les yeux
        last = dict(messages[-1])
        idea = "".join(notes).strip()
        last["content"] = str(last.get("content") or "") + ("\n\n[Tu as déjà réfléchi à cette demande. Tes notes :\n" + idea[-3500:] + "\nN'y reviens pas : écris maintenant la réponse.]" if idea
                                                           else "\n\n[Ton appel d'outil était mal formé. Réécris-le en entier, exactement au format demandé.]" if bad_call
                                                           else "\n\n[Ta réponse précédente était vide. Réponds à cette demande.]")
        async for c in self._stream_chat_raw([*messages[:-1], last], model, options_override, False, None, 0):
            answer, _ = split.feed(c)
            if answer:
                yield answer
        answer, _ = split.flush()
        if answer:
            yield answer

    async def _stream_chat_raw(self, messages: list[dict], model: str | None = None, options_override: dict | None = None,
                               think: bool | None = None, on_thinking=None, _stage: int = 0):
        model_name = model or self.resolve_model()
        # Ce modèle a planté il y a peu malgré tous les essais : on va directement au modèle de secours
        # (sinon chaque étape d'une réponse rejouait 10 rechargements qui plantent)
        fb = self._fallback.get(model_name)
        if _stage == 0 and fb and fb[1] > time.time():
            model_name = fb[0]
        # Modèle en ligne (« api:fournisseur:modèle ») : pas d'Ollama, pas d'échelle mémoire
        if model_name.startswith("api:") and getattr(self, "offline_check", None) and self.offline_check():
            local = self.resolve_model("general") if hasattr(self, "resolve_model") else ""
            if local and not str(local).startswith("api:"):
                model_name = local   # hors connexion : on bascule sur le modèle local
            else:
                raise RuntimeError("Mode hors connexion : ce modèle est en ligne. Choisis un modèle installé sur ce PC.")
        if model_name.startswith("api:"):
            if not self.api_models:
                raise RuntimeError("Les modèles par API ne sont pas disponibles.")
            _, pid, mid = model_name.split(":", 2)
            t0, first, chars = time.time(), None, 0
            async for chunk in self.api_models.stream(pid, mid, fit_messages(messages, 120000),
                                                      self._options(options_override, model_name), think, on_thinking):
                if chunk:
                    first = first or time.time()
                    chars += len(chunk)
                yield chunk
            # Mesures approchées (≈ 4 caractères par token) : l'API ne les renvoie pas toujours en flux
            gen = max(0.001, time.time() - (first or t0))
            tokens = max(1, round(chars / 4))
            self.last_stats = {"model": model_name, "tokens": tokens, "tokens_per_s": round(tokens / gen, 1),
                               "prompt_tokens": 0, "seconds": round(time.time() - t0, 1), "num_ctx": None, "approx": True}
            return
        payload = {
            "model": model_name,
            "messages": messages,
            "stream": True,
            "options": self._options(options_override, model_name),
        }
        self.last_used = time.time(); self._idle_unloaded = False   # économie d'énergie : dernière utilisation
        if self.keep_alive:
            payload["keep_alive"] = self.keep_alive
        use_think = self.think if think is None else think
        if use_think is not None and model_name not in self._no_think_models:
            payload["think"] = use_think

        # Le moteur plante (« EOF » : presque toujours la mémoire) ou refuse un prompt trop long : on réessaie,
        # tant que rien n'a encore été écrit, avec une mémoire de travail plus petite — sans jamais descendre
        # sous ce dont le prompt système a besoin (sinon : « prompt is longer than the context length ») —
        # en retirant les plus vieux échanges, puis en laissant une partie du modèle au processeur.
        original = payload["messages"]
        base_ctx = int(payload["options"].get("num_ctx") or 8192)
        need = sum(_msg_tokens(m) for m in original[:1]) + _msg_tokens(original[-1]) + 1536 if original else 2048
        need_ctx = max(4096, 1 << max(12, (need - 1).bit_length()))
        if base_ctx < need_ctx:
            # Une ancienne limite (enregistrée après un plantage) est trop petite pour ce prompt : on remonte
            base_ctx = min(need_ctx, 32768)
        floor = min(base_ctx, need_ctx)
        # Peu d'essais (chaque essai recharge le modèle : 10 à 20 s) : contexte actuel, puis le plus petit utile,
        # puis une partie du modèle sur le processeur. Après une relance d'Ollama : directement le plus sûr.
        small = max(floor, min(8192, base_ctx))
        # (contexte, couches sur la carte, taille des lots) : des lots plus petits (128 au lieu de 512) réduisent
        # fortement la mémoire de calcul de la carte, sans rien changer à la qualité
        plan = [(c, None, None) for c in ([base_ctx] + ([small] if small < base_ctx else []))] + [(small, None, 128)]
        if _stage == 1:
            plan = [(small, None, 128)]
        if self.gpu_limit.get(model_name):
            plan = [(c, self.gpu_limit[model_name], b) for c, _, b in plan]
        tried_gpu = False
        yielded = False
        last_error = ""
        i = 0
        while i < len(plan):
            ctx, gpu, batch = plan[i]
            payload["options"]["num_ctx"] = ctx
            if gpu is not None:
                payload["options"]["num_gpu"] = gpu
            if batch:
                payload["options"]["num_batch"] = batch
            payload["messages"] = fit_messages(original, ctx, reserve=int(payload["options"].get("num_predict") or 0)
                                               if 0 < int(payload["options"].get("num_predict") or 0) < ctx // 2 else 1536)
            try:
                async for chunk in self._stream_once(payload, model_name, on_thinking):
                    yielded = True
                    yield chunk
                if ctx != base_ctx or gpu is not None or batch:
                    self.ctx_limit[model_name] = ctx
                    if gpu is not None:
                        self.gpu_limit[model_name] = gpu
                    if batch:
                        self.batch_limit[model_name] = batch
                    self._save_limits()
                return
            except _TooLong as e:
                last_error = str(e)
                if yielded:
                    raise RuntimeError(self._explain_error(model_name, last_error))
                # La conversation est trop longue pour cette mémoire : on remonte d'un cran si possible
                # (les échanges anciens sont de toute façon retirés à chaque essai)
                bigger = [c for c in (8192, 12288, 16384, 32768) if c > ctx and c <= max(base_ctx, 16384)]
                if bigger and not any(p[0] == bigger[0] for p in plan[i + 1:]):
                    plan.insert(i + 1, (bigger[0], gpu, batch))
                else:
                    original = fit_messages(original, max(2048, ctx // 2))
                    plan.insert(i + 1, (ctx, gpu, batch)) if i < 8 else None
                i += 1
                continue
            except _EngineCrash as crash:
                last_error = str(crash)
                if yielded:
                    raise RuntimeError(self._explain_error(model_name, last_error))
                nxt = plan[i + 1] if i + 1 < len(plan) else None
                if nxt is None and not tried_gpu:
                    # Plus de marge côté contexte : une partie des couches passe sur le processeur (plus lent,
                    # mais ça répond). Inutile si la RAM elle-même est pleine : ça planterait pareil.
                    tried_gpu = True
                    mem = await self._memory()
                    if not mem or mem.get("ram_free_gb", 99) >= 3:
                        layers = await self._layer_count(model_name)
                        fracs = (0.6,) if _stage == 1 else (0.75, 0.5)
                        steps = [max(1, int(layers * f)) for f in fracs] if layers else [int(64 * f) for f in fracs]
                        for n in steps:
                            plan.append((min(floor, 8192), n, 128))
                        nxt = plan[i + 1]
                if self.on_recover and nxt:
                    try:
                        await self.on_recover(
                            f"Le moteur du modèle a manqué de mémoire : nouvel essai avec un contexte de {nxt[0] // 1024}K tokens"
                            + (f", {nxt[1]} couches sur la carte graphique (le reste sur le processeur)" if nxt[1] else "")
                            + (", calcul par petits lots" if nxt[2] else "") + "…")
                    except Exception:
                        pass
                i += 1
        # Tout a planté. On cherche la vraie cause dans le journal d'Ollama, puis, dans l'ordre :
        # 1) Ollama est relancé une fois avec des réglages mémoire sûrs ; 2) un modèle plus léger installé prend
        # le relais pour cette réponse ; 3) sinon, un message qui dit la vraie cause.
        reason = await asyncio.to_thread(self.crash_reason) if self.is_crash(last_error) else ""
        if self.is_crash(last_error) and _stage == 0 and self.on_engine_crash:
            restarted = False
            try:
                restarted = await self.on_engine_crash(model_name, reason)
            except Exception:
                restarted = False
            if restarted:
                async for chunk in self.stream_chat(messages, model_name, options_override, think, on_thinking, _stage=1):
                    yield chunk
                return
        if self.is_crash(last_error) and _stage < 2 and self.fallback_picker:
            alt = None
            try:
                alt = await self.fallback_picker(model_name)
            except Exception:
                alt = None
            if alt and alt != model_name:
                if self.on_recover:
                    try:
                        await self.on_recover(f"« {model_name} » plante sur ta machine"
                                              + (f" ({reason})" if reason else "") + f" : je réponds avec « {alt} » à la place.")
                    except Exception:
                        pass
                async for chunk in self.stream_chat(messages, alt, options_override, think, on_thinking, _stage=2):
                    yield chunk
                self._fallback[model_name] = (alt, time.time() + 20 * 60)
                return
        if self.is_crash(last_error) and self.on_final_crash:
            try:
                await self.on_final_crash(model_name, reason, await self._memory())
            except Exception:
                pass
        raise RuntimeError(self._explain_error(model_name, last_error, reason))

    @staticmethod
    def crash_reason() -> str:
        """Lit la fin du journal d'Ollama pour donner la VRAIE cause d'un « EOF » (mémoire, version trop
        ancienne, fichier abîmé, pilote…) au lieu de deviner."""
        import os
        from pathlib import Path
        cands = [Path(os.environ.get("LOCALAPPDATA", "")) / "Ollama" / "server.log",
                 Path.home() / ".ollama" / "logs" / "server.log"]
        text = ""
        for p in cands:
            try:
                if p.is_file():
                    with open(p, "rb") as f:
                        f.seek(max(0, p.stat().st_size - 96_000))
                        text = f.read().decode("utf-8", "replace").lower()
                    break
            except OSError:
                continue
        if not text:
            return ""
        tail = text[-60_000:]
        rules = [
            (("out of memory", "cudamalloc failed", "failed to allocate", "insufficient memory", "unable to allocate",
              "cuda error: out of memory", "not enough memory"), "mémoire de la carte graphique pleine"),
            (("unknown model architecture", "unsupported model", "unknown architecture", "unknown pre-tokenizer",
              "error loading model architecture"), "ce modèle est trop récent pour ta version d'Ollama : mets Ollama à jour"),
            (("error loading model", "failed to load model", "invalid file magic", "tensor data is not within",
              "unexpected eof", "corrupt"), "le fichier du modèle semble abîmé : supprime-le et retélécharge-le"),
            (("ggml_assert", "assert failed", "0xc0000409", "0xc0000005", "segmentation fault"),
             "le moteur d'Ollama a planté (souvent corrigé par une mise à jour d'Ollama ou du pilote NVIDIA)"),
            (("cuda driver version is insufficient", "no cuda-capable device", "cuda error"),
             "problème de pilote NVIDIA : mets le pilote à jour"),
        ]
        best, pos = "", -1
        for keys, label in rules:
            for k in keys:
                at = tail.rfind(k)
                if at > pos:
                    best, pos = label, at
        return best

    def _save_limits(self):
        if not self.ctx_path:
            return
        try:
            self.ctx_path.write_text(json.dumps({**self.ctx_limit, "_gpu": self.gpu_limit, "_batch": self.batch_limit, "_v": self.app_version, "_t": time.time()}),
                                     encoding="utf-8")
        except OSError:
            pass

    app_version = ""

    def load_limits(self):
        try:
            data = json.loads(self.ctx_path.read_text(encoding="utf-8"))
        except Exception:
            return
        version, at = data.pop("_v", ""), data.pop("_t", 0)
        if version != self.app_version or time.time() - at > 3 * 86400:
            return      # une panne passagère ne doit pas brider un modèle pour toujours
        self.gpu_limit = {k: int(v) for k, v in (data.pop("_gpu", None) or {}).items()}
        self.batch_limit = {k: int(v) for k, v in (data.pop("_batch", None) or {}).items()}
        self.ctx_limit = {k: int(v) for k, v in data.items() if isinstance(v, (int, float))}

    async def _memory(self) -> dict:
        if not self.memory_probe:
            return {}
        try:
            return await asyncio.to_thread(self.memory_probe)
        except Exception:
            return {}

    async def _layer_count(self, model_name: str) -> int:
        """Nombre de couches du modèle (pour en laisser une partie au processeur)."""
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                r = await client.post(f"{self.base_url}/api/show", json={"model": model_name, "name": model_name})
                info = r.json().get("model_info") or {}
            for k, v in info.items():
                if k.endswith(".block_count"):
                    return int(v)
        except Exception:
            pass
        return 0

    online_rescue = None      # (raison) → True si la réponse peut venir d'Internet (branché par main.py)
    engine_missing = None     # () → True si Ollama n'est pas installé : inutile de l'attendre
    on_down = None      # relance Ollama quand il ne répond plus du tout (branché par main.py)

    async def wait_up(self, secs: float = 60) -> bool:
        """Ollama éteint ou en train de redémarrer : on le lance et on l'attend, au lieu d'échouer tout de suite."""
        t0 = time.time()
        while time.time() - t0 < secs:
            if await self.is_reachable():
                return True
            if self.on_down:
                try:
                    await self.on_down()
                except Exception:
                    pass
            await asyncio.sleep(1)
        return False

    active = 0      # réponses en cours d'écriture : on ne décharge jamais un modèle qui travaille

    async def _stream_once(self, payload: dict, model_name: str, on_thinking):
        self.active += 1
        try:
            for attempt in range(3):
                started = False
                try:
                    async for chunk in self._stream_once_raw(payload, model_name, on_thinking):
                        started = True
                        yield chunk
                    return
                except (httpx.ConnectError, httpx.ConnectTimeout, _EngineCrash):
                    # Moteur éteint ou relancé pendant la demande : ce n'est pas une panne du modèle, on attend et on redemande.
                    if started or attempt == 2 or await self.is_reachable():
                        raise
                    if self.on_recover and attempt == 0:
                        await self.on_recover("Ollama démarre : ta réponse arrive dès qu'il est prêt…")
                    if (self.engine_missing and self.engine_missing()) or not await self.wait_up():
                        raise RuntimeError("Ollama ne démarre pas. Ouvre Contrôle → Cerveau (Ollama) pour le relancer, ou réinstalle-le depuis ollama.com.")
        except (httpx.ConnectError, httpx.ConnectTimeout) as e:
            raise RuntimeError("La connexion avec Ollama a été coupée. Réessaie dans quelques secondes.") from e
        finally:
            self.active -= 1
            self.last_used = time.time()

    async def _stream_once_raw(self, payload: dict, model_name: str, on_thinking):
        async with httpx.AsyncClient(timeout=None) as client:
            for attempt in range(2):
                try:
                    body = {**payload, "messages": [{k: m[k] for k in ("role", "content", "images") if k in m} for m in payload["messages"]]}
                    async with client.stream("POST", f"{self.base_url}/api/chat", json=body) as response:
                        if response.status_code >= 400:
                            raw = (await response.aread()).decode("utf-8", errors="replace")
                            try:
                                message = json.loads(raw).get("error", raw)
                            except json.JSONDecodeError:
                                message = raw
                            # Modèle sans mode « thinking » : on retient l'info et on réessaie sans
                            if attempt == 0 and "think" in payload and "think" in message.lower():
                                self._no_think_models.add(model_name)
                                payload.pop("think")
                                continue
                            if any(m in message.lower() for m in self.TOO_LONG_MARKERS):
                                raise _TooLong(message)
                            if BAD_CALL.search(message):
                                raise _BadCall(message)
                            if self.is_crash(message):
                                raise _EngineCrash(message)
                            raise RuntimeError(self._explain_error(model_name, message))
                        async for line in response.aiter_lines():
                            if not line:
                                continue
                            data = json.loads(line)
                            if data.get("error"):
                                if any(m in data["error"].lower() for m in self.TOO_LONG_MARKERS):
                                    raise _TooLong(data["error"])
                                if BAD_CALL.search(data["error"]):
                                    raise _BadCall(data["error"])
                                if self.is_crash(data["error"]):
                                    raise _EngineCrash(data["error"])
                                raise RuntimeError(self._explain_error(model_name, data["error"]))
                            msg = data.get("message") or {}
                            if msg.get("thinking") and on_thinking:
                                await on_thinking(msg["thinking"])
                            if msg.get("content"):
                                yield msg["content"]
                            # Modèles dont Ollama lit lui-même les appels d'outils (Qwen 3.5 officiel…) : il les retire du texte et les donne à part
                            for c in msg.get("tool_calls") or []:
                                f = c.get("function") or {}
                                args = f.get("arguments")
                                yield "\n" + call_text(str(f.get("name") or ""), args if isinstance(args, dict) else {}) + "\n"
                            if data.get("done"):
                                tokens, ns = data.get("eval_count") or 0, data.get("eval_duration") or 0
                                self.last_stats = {
                                    "model": model_name,
                                    "tokens": tokens,
                                    "tokens_per_s": round(tokens / (ns / 1e9), 1) if ns else None,
                                    "prompt_tokens": data.get("prompt_eval_count") or 0,
                                    "seconds": round((data.get("total_duration") or 0) / 1e9, 1),
                                    "num_ctx": payload["options"].get("num_ctx"),
                                }
                                break
                        return
                except _NET_ERRORS as e:
                    raise _EngineCrash(f"EOF ({e})")

    @classmethod
    def _explain_error(cls, model_name: str, message: str, reason: str = "") -> str:
        if "not found" in message.lower():
            return (f"Le modèle « {model_name} » n'est pas installé. Télécharge-le dans l'onglet Modèles "
                    f"(ou : ollama pull {model_name}).")
        if any(m in message.lower() for m in cls.TOO_LONG_MARKERS):
            return (f"La conversation est trop longue pour la mémoire de travail de « {model_name} », même en retirant "
                    "les plus vieux messages. Ouvre une nouvelle conversation (le résumé de celle-ci reste en mémoire), "
                    "ou augmente le contexte dans Modèles → Performance.")
        if cls.is_crash(message):
            cause = f"Cause trouvée dans le journal d'Ollama : {reason}. " if reason else ""
            return (f"Le moteur du modèle « {model_name} » s'est arrêté (« {message[:60]} ») malgré tous les essais "
                    "(moins de mémoire de travail, petits lots de calcul, Ollama relancé). " + cause +
                    "La carte d’aide dans la conversation montre ce qui prend la mémoire et les solutions en un clic.")
        return f"Erreur Ollama ({model_name}) : {message}"

    async def warm(self, system: str) -> bool:
        """Charge le modèle avec les réglages exacts du chat (un autre contexte l'obligerait à se recharger au premier message) et lui fait lire
        d'avance la consigne de base."""
        name = self.resolve_model()
        if name.startswith("api:") or self.active:
            return False
        self.last_used, self._idle_unloaded = time.time(), False
        body = {"model": name, "stream": False, "messages": [{"role": "system", "content": system}, {"role": "user", "content": "Bonjour"}],
                "options": {**self._options(None, name), "num_predict": 1}}
        if self.keep_alive:
            body["keep_alive"] = self.keep_alive
        if name not in self._no_think_models:
            body["think"] = False
        async with httpx.AsyncClient(timeout=300) as client:
            r = await client.post(f"{self.base_url}/api/chat", json=body)
            if r.status_code >= 400 and "think" in body and "think" in r.text.lower():
                self._no_think_models.add(name)
                body.pop("think")
                r = await client.post(f"{self.base_url}/api/chat", json=body)
        return r.status_code < 400

    async def chat(self, messages: list[dict], model: str | None = None, think: bool | None = None,
                   options_override: dict | None = None, on_thinking=None) -> str:
        """Appel non-streamé, retourne la réponse complète (la réflexion part vers on_thinking si donné)."""
        full, note = "", {}
        async for chunk in self.stream_chat(messages, model=model, think=think, options_override=options_override,
                                            on_thinking=on_thinking, note=note):
            full += chunk
        return unloop(full, note["loop"]) if note.get("loop") else full

    async def chat_with_images(self, prompt: str, images_b64: list[str], model: str | None = None) -> str:
        """Appel avec une ou plusieurs images (modèle qui lit les images, ex : Qwen 3.6)."""
        name = model or self.resolve_model("vision")
        if name.startswith("api:"):
            return await self.chat([{"role": "user", "content": prompt, "images": images_b64}], model=name)
        self.last_used = time.time(); self._idle_unloaded = False
        payload = {
            "model": name,
            "messages": [{"role": "user", "content": prompt, "images": images_b64}],
            "stream": False,
            "options": self._options(model=name),
        }
        async with httpx.AsyncClient(timeout=None) as client:
            resp = await client.post(f"{self.base_url}/api/chat", json=payload)
            resp.raise_for_status()
            data = resp.json()
            return data.get("message", {}).get("content", "")

    async def embed(self, text: str, model: str | None = None) -> list[float]:
        """Retourne le vecteur d'embedding d'un texte (pour la mémoire sémantique)."""
        payload = {"model": model or self.resolve_model("embedding"), "prompt": text}
        async with httpx.AsyncClient(timeout=None) as client:
            resp = await client.post(f"{self.base_url}/api/embeddings", json=payload)
            resp.raise_for_status()
            return resp.json().get("embedding", [])

    async def list_models(self) -> list[dict]:
        """Modèles installés dans Ollama (nom, taille en Go)."""
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(f"{self.base_url}/api/tags")
            resp.raise_for_status()
            return [
                {"name": m["name"], "size_gb": round(m.get("size", 0) / 1e9, 1)}
                for m in resp.json().get("models", [])
            ]

    async def pull_model(self, name: str, on_progress=None, on_detail=None) -> str:
        """Télécharge un modèle Ollama.
        on_progress(texte) : « 42 % » à chaque pour cent gagné (compatibilité).
        on_detail(dict) : octets reçus, taille totale, débit et temps restant, deux fois par seconde."""
        import time
        layers: dict[str, tuple[float, float]] = {}
        last_pct, last_detail, speed = -1, 0.0, 0.0
        mark_t, mark_b = time.time(), 0.0
        async with httpx.AsyncClient(timeout=None) as client:
            async with client.stream("POST", f"{self.base_url}/api/pull", json={"model": name, "name": name}) as resp:
                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    data = json.loads(line)
                    if "error" in data:
                        if on_detail:
                            await on_detail({"status": "error", "error": data["error"]})
                        return f"Erreur : {data['error']}"
                    status = data.get("status", "")
                    if data.get("digest") and data.get("total"):
                        layers[data["digest"]] = (float(data.get("completed") or 0), float(data["total"]))
                    done = sum(c for c, _ in layers.values())
                    total = sum(t for _, t in layers.values())
                    now = time.time()
                    if now - mark_t >= 0.5 and done >= mark_b:
                        inst = (done - mark_b) / (now - mark_t)
                        speed = inst if speed <= 0 else 0.7 * speed + 0.3 * inst
                        mark_t, mark_b = now, done
                    if on_progress and total:
                        pct = int(done * 100 / total)
                        if pct > last_pct:
                            last_pct = pct
                            await on_progress(f"{pct} %")
                    if on_detail and (now - last_detail >= 0.5 or status in ("success", "verifying sha256 digest")):
                        last_detail = now
                        phase = ("verification" if status.startswith("verifying") else
                                 "fin" if status in ("writing manifest", "success") else "telechargement")
                        await on_detail({"status": phase, "done": done, "total": total, "speed": speed,
                                         "eta": (total - done) / speed if speed > 0 and total else None})
        if on_detail:
            await on_detail({"status": "termine", "done": sum(t for _, t in layers.values()),
                             "total": sum(t for _, t in layers.values()), "speed": 0, "eta": 0})
        return f"Modèle {name} téléchargé."

    def set_role_model(self, role: str, model_name: str) -> str:
        """Assigne un modèle à un rôle (general/coder/vision/embedding) pour la session en cours."""
        self.models[role] = model_name
        if role == "general":
            self.model = model_name
        return f"Rôle '{role}' -> {model_name}."

    async def loaded_models(self) -> list[dict]:
        """Modèles actuellement chargés par Ollama, avec la part en mémoire graphique (GPU) et en RAM."""
        async with httpx.AsyncClient(timeout=3) as client:
            resp = await client.get(f"{self.base_url}/api/ps")
            resp.raise_for_status()
        out = []
        for m in resp.json().get("models", []):
            size, vram = m.get("size") or 0, m.get("size_vram") or 0
            out.append({"name": m.get("name"), "size_gb": round(size / 1e9, 1),
                        "gpu_percent": round(100 * vram / size) if size else None,
                        "context": m.get("context_length")})
        return out

    async def unload_models(self) -> int:
        """Libère la mémoire (VRAM + RAM) : Ollama garde sinon le modèle chargé pendant keep_alive."""
        count = 0
        for m in await self.loaded_models():
            async with httpx.AsyncClient(timeout=30) as client:
                await client.post(f"{self.base_url}/api/generate", json={"model": m["name"], "keep_alive": 0})
            count += 1
        return count

    async def is_reachable(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=3) as client:
                resp = await client.get(f"{self.base_url}/api/tags")
                return resp.status_code == 200
        except Exception:
            return False

THINK_TAG_HINT = ("\n\nAvant chaque réponse, écris ta réflexion entre <think> et </think> (en français, par étapes courtes), "
                  "puis ta réponse ou ton appel d'outil après </think>.")


class ThinkSplitter:
    """Sépare en direct le texte entre <think>…</think> (ou <thinking>…</thinking>) du reste de la réponse,
    même quand une balise arrive coupée en deux morceaux."""
    OPEN = ("<think>", "<thinking>")
    CLOSE = ("</think>", "</thinking>")

    def __init__(self):
        self.buf = ""
        self.inside = False
        self.seen_text = False   # une balise ouvrante n'est reconnue qu'en début de réponse (ou après une réflexion)

    def _cut_partial(self, tags):
        # garde en réserve une fin de tampon qui pourrait être le début d'une balise
        for k in range(min(len(self.buf), max(len(t) for t in tags) - 1), 0, -1):
            tail = self.buf[-k:]
            if any(t.startswith(tail) for t in tags):
                return self.buf[:-k], tail
        return self.buf, ""

    def feed(self, chunk: str):
        self.buf += chunk or ""
        answer, thought = "", ""
        while self.buf:
            if self.inside:
                idx = [(self.buf.find(t), t) for t in self.CLOSE if self.buf.find(t) >= 0]
                if idx:
                    i, t = min(idx)
                    thought += self.buf[:i]
                    self.buf = self.buf[i + len(t):].lstrip("\n")
                    self.inside = False
                    continue
                emit, keep = self._cut_partial(self.CLOSE)
                thought += emit
                self.buf = keep
                break
            if not self.seen_text:
                stripped = self.buf.lstrip()
                if not stripped:
                    break
                hit = next((t for t in self.OPEN if stripped.startswith(t)), None)
                if hit:
                    self.buf = stripped[len(hit):]
                    self.inside = True
                    continue
                if any(t.startswith(stripped) for t in self.OPEN):
                    break   # peut-être le début de <think> : on attend la suite
                self.seen_text = True
            answer += self.buf
            self.buf = ""
        return answer, thought

    def flush(self):
        rest, self.buf = self.buf, ""
        return ("", rest) if self.inside else (rest, "")
