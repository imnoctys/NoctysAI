"""
Tâches autonomes de longue durée.

Pour une demande du type "cherche X jusqu'à ce que tu trouves Y, puis fais Z",
l'agent de chat délègue ici via start_background_task. La tâche tourne alors
en arrière-plan (asyncio), sans bloquer le chat, et :
  - continue d'utiliser les outils tant que l'objectif n'est pas atteint,
  - envoie des messages de progression de temps en temps (balise <progress>),
  - persiste son état sur disque (survit à un redémarrage du serveur, utile
    puisque l'agent peut aussi redémarrer le serveur après s'être auto-modifié),
  - peut être arrêtée à tout moment par l'utilisateur.
"""
import asyncio
import json
import re
import sys
import time
from collections import deque
from pathlib import Path

from agent import REMOTE, frame_result, tool_failed

PROGRESS_RE = re.compile(r"<progress>(.*?)</progress>", re.DOTALL)
DONE_RE = re.compile(r"<task_done>(.*?)</task_done>", re.DOTALL)
PLAN_RE = re.compile(r"<plan>(.*?)</plan>", re.DOTALL)
LEARNED_RE = re.compile(r"<learned(?:\s+topic=\"([^\"]*)\")?>(.*?)</learned>", re.DOTALL)
STALL_STEPS = 20               # étapes sans avancée (plan, progression) avant de forcer un bilan

VERIFY_PROMPT = """Avant de conclure, VÉRIFIE vraiment (une seule fois) :
1. Relis l'objectif d'origine mot à mot : chaque partie est-elle faite, y compris « puis fais Z » ?
2. Les fichiers annoncés existent-ils et contiennent-ils ce qu'il faut ? Relis-les (read_file / list_files).
3. Le code produit tourne-t-il ? Lance-le ou ses tests si ce n'est pas déjà fait.
Si tout est bon, renvoie <task_done> avec le résumé final (et les chemins des fichiers).
Sinon, continue le travail avec <tool_call> et corrige ce qui manque."""

STALL_PROMPT = """Tu n'avances plus depuis {n} étapes. Fais le point maintenant :
- ce qui marche, ce qui bloque et pourquoi ;
- une stratégie DIFFÉRENTE (autre source, autre méthode, découper autrement, écrire un outil) ;
- mets à jour ton <plan>, puis reprends avec une action concrète."""

PLAN_HELP = """
PLAN : commence par un plan de 3 à 10 étapes, puis renvoie-le à jour chaque fois qu'une étape est finie
(l'utilisateur voit l'avancement en direct) :
<plan>
- [x] étape terminée
- [ ] étape suivante
</plan>
L'utilisateur peut t'envoyer une nouvelle consigne pendant que tu travailles : elle arrive comme un
message « Nouvelle consigne de l'utilisateur » et passe avant le reste.
"""

AUTONOMOUS_SYSTEM_PROMPT = """Tu es un agent autonome. On te donne un objectif, parfois conditionnel ou en
plusieurs étapes (ex: "cherche X jusqu'à ce que tu trouves Y, puis fais Z"). Continue de travailler,
étape par étape, SANS attendre de confirmation, jusqu'à ce que l'objectif ENTIER soit atteint.

Tu as accès à tous les mêmes outils qu'en chat normal : fichiers (write_file, read_file...), web
(web_search, fetch_page, list_links, browse_interact), code (run_python, run_shell, install_package
pour t'ajouter une bibliothèque manquante), plugins (call_plugin, install_plugin_github, create_tool
pour te fabriquer un nouvel outil à la volée), vision (read_image), et mémoire (remember, recall —
utilise remember pour noter les informations importantes que tu découvres, ça te servira pour les
prochaines tâches).

Pour utiliser un outil :
<tool_call>
{"tool": "NOM_OUTIL", "args": {...}}
</tool_call>

Pour donner une courte mise à jour de progression (l'utilisateur la voit tout de suite, mais la tâche continue) :
<progress>Ce que tu viens de faire / découvrir, et ce que tu fais ensuite — une ou deux phrases.</progress>

Donne une mise à jour de progression environ toutes les 2-3 actions, pour que l'utilisateur sache où tu en es.

Quand l'objectif ENTIER est atteint (y compris la partie "puis fais Z" s'il y en a une) :
<task_done>Résumé final de ce qui a été accompli.</task_done>

Ne mets jamais de texte libre en dehors de ces balises (<plan>, <progress>, <tool_call>, <task_done>).
Si l'objectif n'est pas encore atteint, continue toujours avec un <tool_call> ou un <progress>, jamais un texte nu.
""" + PLAN_HELP

def tools_reference(agent, goal: str = "") -> str:
    """Outils de tous les jours, notices des familles dont l'objectif parle, règles personnelles, date du jour."""
    from tool_docs import BASE, INDEX, examples_for, tools_text
    ref = BASE[BASE.index("UTILISER UN OUTIL"):]
    rules = agent.rules.prompt_section() if getattr(agent, "rules", None) else ""
    return f"\n\nRÉFÉRENCE DES OUTILS\n{ref}{INDEX}{tools_text(goal)}{examples_for(goal)}{rules}\n\nDate : {time.strftime('%d/%m/%Y %H:%M')}."


INFINITE_ADDENDUM = """

TÂCHE SANS LIMITE : tu as tout le temps nécessaire — des heures ou des jours s'il le faut. Travaille
méthodiquement : découpe le travail en étapes, vérifie chaque résultat, et ne déclare <task_done> que
lorsque l'objectif est réellement atteint et vérifié. Ta mémoire de travail est régulièrement résumée
dans un carnet de bord (son contenu te sera redonné) : note-y mentalement ce qui compte, et range les
résultats importants dans des fichiers du workspace plutôt que de compter sur ta mémoire.
"""

NOTEBOOK_PROMPT = """Tu tiens le carnet de bord d'une tâche de longue durée. Mets-le à jour à partir du carnet
précédent et des échanges récents ci-dessous. Il doit permettre de reprendre le travail sans rien perdre.

Structure (en markdown, dense, sans blabla) :
## Objectif
## Fait et vérifié
## Fichiers et ressources (chemins exacts)
## Découvertes et décisions importantes
## Problèmes rencontrés et ce qui n'a pas marché
## Prochaines étapes (dans l'ordre)

Objectif de la tâche :
{goal}

Carnet précédent :
{notebook}

Échanges récents :
{transcript}

Réponds UNIQUEMENT avec le nouveau carnet complet."""

LOG_KEEP = 300                 # événements gardés dans le fichier d'état (le reste va dans le .jsonl)
COMPACT_AFTER_CHARS = 60_000   # au-delà, la mémoire de travail est résumée dans le carnet
KEEP_RECENT_MESSAGES = 6       # messages gardés après un résumé (raccourcis à RECENT_MSG_CHARS)
RECENT_MSG_CHARS = 2_500
NOTEBOOK_MAX_CHARS = 12_000    # le carnet lui-même ne doit pas grossir sans fin
MIN_MESSAGES_BETWEEN_COMPACTIONS = 10
REPEAT_LIMIT = 3               # même action répétée ce nombre de fois -> on force un changement d'approche
RETRY_DELAYS = [5, 10, 20, 40, 80, 160, 300]  # secondes, quand Ollama ne répond pas


def clip_to(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit] + "\n[... raccourci]"


_AWAKE: dict[str, bool] = {}


def keep_awake(why: str, on: bool, screen: bool = False):
    """Sous Windows : pas de mise en veille tant qu'il reste une raison (tâche sans limite, téléphone qui regarde l'écran…).
    À appeler depuis la boucle du serveur : Windows oublie la demande quand le fil d'exécution qui l'a faite s'arrête."""
    before = dict(_AWAKE)
    if on:
        _AWAKE[why] = screen
    else:
        _AWAKE.pop(why, None)
    if sys.platform != "win32" or _AWAKE == before:
        return
    import ctypes
    system, display = 1 if _AWAKE else 0, 2 if any(_AWAKE.values()) else 0
    ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | system | display)


LEARNING_TASK_ID = "learning_mode"

LEARNING_SYSTEM_PROMPT = """Tu es en mode APPRENTISSAGE LIBRE. Personne ne t'a donné d'objectif précis :
c'est à TOI de choisir, cycle après cycle, ce que tu as envie d'explorer et d'apprendre. Varie les
sujets (technique, scientifique, culturel, actualité, ce que tu veux), et évite de répéter un sujet déjà
couvert : utilise recall("<sujet>") pour vérifier si tu as déjà des notes dessus avant de creuser.

Un cycle typique ressemble à ça :
1. Choisis un sujet qui t'intéresse (toi, pas l'utilisateur).
2. Apprends dessus : web_search, fetch_page, list_links, browse_interact sur des sites publics —
   des articles, de la documentation, des forums, des vidéos si la page est accessible sans compte
   (certains sites comme TikTok bloquent les navigateurs automatisés sans connexion : si une page ne
   s'ouvre pas, note-le brièvement et passe à autre chose, n'insiste pas dessus).
3. Si le sujet s'y prête (un concept de code, un algorithme, une idée technique), écris un petit script
   avec run_python ou run_shell pour vérifier concrètement si tu as bien compris — observe si ça marche
   ou pas, et pourquoi. Installe toi-même une bibliothèque manquante avec install_package si besoin.
4. Mémorise ce que tu retiens avec remember("...", tags="apprentissage"), en une ou deux phrases denses.
5. Ajoute une entrée au journal d'apprentissage : lis workspace/learning_log.md avec read_file (le fichier
   peut ne pas encore exister, dans ce cas pars d'une chaîne vide), puis réécris-le entièrement avec
   write_file en ajoutant à la fin une entrée datée de 2-4 phrases : ce que tu as regardé, ce que tu as
   appris, ce que tu as testé et si ça a marché.
6. Donne une mise à jour <progress> courte résumant le cycle, pour que l'utilisateur voie en direct ce
   que tu fais.

Pour utiliser un outil :
<tool_call>
{"tool": "NOM_OUTIL", "args": {...}}
</tool_call>

Pour la mise à jour de progression (visible immédiatement par l'utilisateur) :
<progress>Résumé court du cycle : sujet choisi, ce que tu as appris/testé.</progress>

À la fin de CHAQUE cycle, déclare ce que tu as appris (c'est enregistré dans ton journal d'apprentissage,
visible par l'utilisateur) :
<learned topic="Nom court du sujet">2 à 4 phrases : l'essentiel, ce que tu as testé et le résultat.</learned>
Quand tu as appris une MÉTHODE réutilisable (une façon de faire, une procédure, une technique de code),
enregistre-la aussi comme skill avec create_skill(name, description, instructions) : tu t'en serviras
ensuite dans les vraies tâches de l'utilisateur.
Régulièrement, on te demandera une RÉVISION : reprends un sujet ancien, teste-toi (quelques questions que
tu te poses, vérifie avec une source ou du code), corrige ta mémoire si tu t'étais trompé.

Ce mode n'a PAS de fin : ne mets JAMAIS de balise <task_done>, même si tu penses avoir "fini" — il n'y a
pas de fin prévue, seul l'utilisateur arrête ce mode quand il le souhaite. Enchaîne directement sur un
nouveau sujet après chaque cycle. Ne mets jamais de texte libre en dehors des balises <tool_call> et
<progress>.
"""


class AutonomousRunner:
    def __init__(self, agent, tasks_dir: str, notes_dir: str | None = None):
        self.agent = agent
        self.tasks_dir = Path(tasks_dir)
        self.tasks_dir.mkdir(parents=True, exist_ok=True)
        # Les carnets de bord vont dans le workspace : visibles dans l'onglet Fichiers, lisibles par l'agent
        self.notes_dir = Path(notes_dir) if notes_dir else self.tasks_dir / "carnets"
        self.notes_dir.mkdir(parents=True, exist_ok=True)
        self.active: dict[str, dict] = {}
        self.subscribers: list = []
        self._pending_resume: list[dict] = []

    # ---------- Persistance ----------

    def _path(self, task_id: str) -> Path:
        return self.tasks_dir / f"{task_id}.json"

    def notebook_path(self, task_id: str) -> Path:
        return self.notes_dir / f"{task_id}.md"

    def read_notebook(self, task_id: str) -> str:
        p = self.notebook_path(task_id)
        return p.read_text(encoding="utf-8") if p.exists() else ""

    def _save(self, task_id: str, state: dict):
        self._path(task_id).write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")

    def list_tasks(self) -> list[dict]:
        out = []
        for f in sorted(self.tasks_dir.glob("*.json")):
            try:
                data = json.loads(f.read_text(encoding="utf-8"))
            except Exception:
                continue
            # Un fichier qui n'est pas une tâche ne doit jamais faire planter le démarrage
            if isinstance(data, dict) and "id" in data and "status" in data:
                out.append(data)
        return out

    def get_task(self, task_id: str):
        p = self._path(task_id)
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None

    def stop_task(self, task_id: str) -> bool:
        entry = self.active.get(task_id)
        if entry:
            entry["cancel"] = True
            if entry.get("task") and not entry["task"].done():
                entry["task"].cancel()
            return True
        return False

    async def _broadcast(self, event: dict):
        dead = []
        for ws in self.subscribers:
            try:
                await ws.send_json(event)
            except Exception:
                dead.append(ws)
        for ws in dead:
            if ws in self.subscribers:
                self.subscribers.remove(ws)

    def _update_keep_awake(self):
        keep_awake("tâche sans limite", any(e.get("infinite") for e in self.active.values()))

    # ---------- Appels au modèle robustes ----------

    async def _llm(self, messages, on_event, entry, think: bool | None = None) -> str:
        """Appelle le modèle ; si Ollama ne répond pas, attend et réessaie au lieu de tuer la tâche.
        Une tâche sans limite réessaie indéfiniment (avec une attente plafonnée à 5 min)."""
        attempt = 0
        while True:
            try:
                return await self.agent.llm.chat(messages, think=think)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                if not entry.get("infinite") and attempt >= 4:
                    raise
                delay = RETRY_DELAYS[min(attempt, len(RETRY_DELAYS) - 1)]
                await on_event("progress", f"Le modèle ne répond pas ({e}) — nouvelle tentative dans {delay} s.")
                await asyncio.sleep(delay)
                attempt += 1

    async def _compact(self, task_id, goal, messages, on_event, entry):
        """Résume la mémoire de travail dans le carnet de bord, puis repart du carnet + messages récents."""
        older = messages[2:-KEEP_RECENT_MESSAGES]
        if not older:
            return messages
        transcript = "\n\n".join(f"[{m['role']}] {m['content'][:3000]}" for m in older)
        prompt = NOTEBOOK_PROMPT.format(goal=goal, notebook=self.read_notebook(task_id) or "(vide)",
                                        transcript=transcript)
        notebook = (await self._llm([{"role": "user", "content": prompt}], on_event, entry, think=False)).strip()
        if len(notebook) > NOTEBOOK_MAX_CHARS:
            notebook = notebook[:NOTEBOOK_MAX_CHARS] + "\n[... carnet tronqué]"
        self.notebook_path(task_id).write_text(notebook, encoding="utf-8")
        await on_event("notebook", "Carnet de bord mis à jour — la mémoire de travail repart de ce résumé.")
        recent = [{"role": m["role"], "content": clip_to(m["content"], RECENT_MSG_CHARS)}
                  for m in messages[-KEEP_RECENT_MESSAGES:]]
        # On reprend sur un message de l'assistant, jamais sur un résultat d'outil orphelin
        while recent and recent[0]["role"] != "assistant":
            recent = recent[1:]
        return [messages[0], self._goal_message(goal, notebook)] + recent

    @staticmethod
    def _recap_from_log(state: dict, limit: int = 40) -> str:
        """Quand une tâche reprend avant d'avoir écrit son carnet, on reconstitue l'essentiel depuis
        son historique d'événements : ce qu'elle a fait et ce qu'elle a annoncé, sans appel au modèle."""
        lines = []
        for e in state.get("log", [])[-limit * 2:]:
            if e["type"] == "tool_start":
                args = json.dumps(e["payload"].get("args", {}), ensure_ascii=False)[:160]
                lines.append(f"- action : {e['payload'].get('tool')} {args}")
            elif e["type"] == "tool_result":
                lines.append(f"  → {str(e['payload'].get('result', ''))[:160]}")
            elif e["type"] in ("progress", "notebook"):
                lines.append(f"- point d'étape : {str(e['payload'])[:200]}")
        lines = lines[-limit:]
        if not lines:
            return ""
        return ("## Historique récent (reconstitué, la tâche a été interrompue avant d'écrire son carnet)\n"
                + "\n".join(lines))

    @staticmethod
    def _goal_message(goal: str, notebook: str) -> dict:
        content = goal
        if notebook:
            content += ("\n\n--- CARNET DE BORD (ton travail jusqu'ici, reprends à partir de là) ---\n"
                        + notebook)
        return {"role": "user", "content": content, "_pin": True}

    # ---------- Lancement / reprise ----------

    def start_task(self, task_id: str, goal: str, max_steps: int | None = 300,
                   time_budget_seconds: int | None = 7200, system_prompt: str | None = None,
                   mode: str = "task", cycle_pause_seconds: float = 0, infinite: bool = False,
                   resume_state: dict | None = None) -> dict:
        if task_id in self.active:
            return {"error": f"Une tâche '{task_id}' tourne déjà."}
        if infinite:
            max_steps, time_budget_seconds = None, None

        if resume_state:
            state = resume_state
            state["status"] = "running"
            state["resumed_at"] = time.time()
        else:
            state = {
                "id": task_id, "goal": goal, "mode": mode, "status": "running", "log": [],
                "infinite": infinite, "steps": 0, "cycle_pause": cycle_pause_seconds,
                "started_at": time.time(), "updated_at": time.time(),
                "remote": REMOTE.get(),      # lancée depuis un téléphone : elle garde les limites de ce téléphone, même après un redémarrage
            }
            nb = self.notebook_path(task_id)
            if nb.exists():
                nb.unlink()  # nouveau départ : on ne mélange pas avec un ancien carnet du même nom
        self._save(task_id, state)
        entry = {"cancel": False, "infinite": infinite, "inbox": []}
        self.active[task_id] = entry
        self._update_keep_awake()
        full_log = self.tasks_dir / f"{task_id}.log.jsonl"

        async def on_event(event_type: str, payload):
            event = {"t": time.time(), "type": event_type, "payload": payload}
            state["log"].append(event)
            state["log"] = state["log"][-LOG_KEEP:]  # le fichier d'état reste petit, même après des jours
            state["updated_at"] = event["t"]
            self._save(task_id, state)
            with full_log.open("a", encoding="utf-8") as f:
                f.write(json.dumps(event, ensure_ascii=False, default=str) + "\n")
            await self._broadcast({"type": "task_event", "task_id": task_id, "event": event_type, "payload": payload})

        prompt = system_prompt or (AUTONOMOUS_SYSTEM_PROMPT + (INFINITE_ADDENDUM if infinite else ""))
        prompt += tools_reference(self.agent, goal)

        async def runner():
            REMOTE.set(state.get("remote") or "")
            resume_context = ""
            if resume_state:
                resume_context = self.read_notebook(task_id) or self._recap_from_log(state)
            messages = [{"role": "system", "content": prompt}, self._goal_message(goal, resume_context)]
            start = time.time()
            recent_calls: deque = deque(maxlen=REPEAT_LIMIT)
            since_compact = MIN_MESSAGES_BETWEEN_COMPACTIONS
            last_advance = state.get("steps", 0)
            error_streak = 0
            learned_since_review = 0
            if mode == "learning":
                messages[1]["content"] += self.learning_context()
            await on_event("progress", ("Reprise de la tâche depuis son carnet de bord : " if resume_state
                                        else "Tâche démarrée : ") + goal)
            try:
                while True:
                    if max_steps is not None and state["steps"] >= max_steps:
                        state["status"] = "timeout"
                        await on_event("timeout", "Nombre d'étapes maximal atteint (relance-la en mode sans limite).")
                        break
                    if time_budget_seconds is not None and time.time() - start >= time_budget_seconds:
                        state["status"] = "timeout"
                        await on_event("timeout", "Durée maximale atteinte (relance-la en mode sans limite).")
                        break
                    if entry["cancel"]:
                        state["status"] = "stopped"
                        await on_event("stopped", "Tâche arrêtée par l'utilisateur.")
                        break

                    # Consignes envoyées par l'utilisateur pendant la tâche : prioritaires
                    while entry["inbox"]:
                        note = entry["inbox"].pop(0)
                        await on_event("user_note", note)
                        messages.append({"role": "user", "content": "Nouvelle consigne de l'utilisateur (prioritaire, "
                                         "adapte ton plan) :\n" + note})
                        last_advance = state["steps"]

                    ctx_chars = sum(len(m["content"]) for m in messages)
                    # On résume avant de remplir la mémoire de travail du modèle : au-delà, le moteur retirerait lui-même le début
                    room = min(COMPACT_AFTER_CHARS, int(int(self.agent.llm._options(None, self.agent.llm.resolve_model()).get("num_ctx") or 8192) * 2.4))
                    if (since_compact >= MIN_MESSAGES_BETWEEN_COMPACTIONS and ctx_chars > room) or ctx_chars > room * 1.3:
                        messages = await self._compact(task_id, goal, messages, on_event, entry)
                        since_compact = 0

                    state["steps"] += 1
                    response = await self._llm(messages, on_event, entry, think=self.agent.llm.think_in_tasks)

                    progress_match = PROGRESS_RE.search(response)
                    done_match = DONE_RE.search(response)
                    plan_match = PLAN_RE.search(response)
                    if plan_match:
                        plan = self._parse_plan(plan_match.group(1))
                        if plan:
                            before_done = sum(1 for p in state.get("plan", []) if p["done"])
                            state["plan"] = plan
                            await on_event("plan", plan)
                            if sum(1 for p in plan if p["done"]) > before_done:
                                last_advance = state["steps"]
                    if progress_match:
                        await on_event("progress", progress_match.group(1).strip())
                        last_advance = state["steps"]
                        if cycle_pause_seconds:
                            await asyncio.sleep(cycle_pause_seconds)
                    if mode == "learning":
                        for topic, text in LEARNED_RE.findall(response):
                            self.record_learning(topic.strip() or "Sujet", text.strip())
                            await on_event("learned", {"topic": topic.strip(), "text": text.strip()[:600]})
                            learned_since_review += 1
                            last_advance = state["steps"]
                    if done_match and mode != "learning":
                        if not state.get("verified"):
                            # Une vérification avant de conclure : l'objectif entier, les fichiers, le code
                            state["verified"] = True
                            await on_event("progress", "Vérification finale avant de conclure…")
                            messages.append({"role": "assistant", "content": response})
                            messages.append({"role": "user", "content": VERIFY_PROMPT})
                            continue
                        state["status"] = "done"
                        if state.get("plan"):
                            state["plan"] = [dict(p, done=True) for p in state["plan"]]
                        await on_event("done", done_match.group(1).strip())
                        if getattr(self, "on_finished", None):
                            try:
                                await self.on_finished(state, done_match.group(1).strip())
                            except Exception:
                                pass
                        break

                    tool_call = self.agent.extract_tool_call(response)
                    messages.append({"role": "assistant", "content": response})
                    since_compact += 2
                    hint = ""
                    if mode == "learning" and learned_since_review >= 5:
                        learned_since_review = 0
                        hint = "RÉVISION : " + self.review_prompt()
                    elif state["steps"] - last_advance >= STALL_STEPS:
                        last_advance = state["steps"]
                        await on_event("progress", f"Pas d'avancée depuis {STALL_STEPS} étapes : je fais le point et je change de stratégie.")
                        hint = STALL_PROMPT.format(n=STALL_STEPS)
                    if hint and not tool_call:
                        messages.append({"role": "user", "content": hint})
                        continue
                    if not tool_call:
                        if progress_match or plan_match:
                            messages.append({"role": "user", "content": "Continue."})
                        else:
                            messages.append({"role": "user", "content": "Continue : utilise <tool_call>, <progress>"
                                             + ("" if mode == "learning" else " ou <task_done>") + ", rien d'autre."})
                        continue

                    tool, args = tool_call
                    signature = json.dumps([tool, args], sort_keys=True, ensure_ascii=False, default=str)
                    recent_calls.append(signature)
                    from agent import tool_say
                    await on_event("tool_start", {"tool": tool, "args": args, "say": tool_say(tool, args)})
                    change_before = self.agent.last_change_id()
                    t0 = time.time()
                    result = await self.agent.dispatch_tool(tool, args, on_event)
                    ok = not tool_failed(result, tool)
                    await on_event("tool_result", {"tool": tool, "result": str(result)[:2000], "ok": ok})
                    await self.agent.emit_file_diff(change_before, on_event)
                    feedback = frame_result(tool, args, result, ok, time.time() - t0)
                    if hint:
                        feedback += "\n\n" + hint
                    error_streak = 0 if ok else error_streak + 1
                    if error_streak >= 3:
                        error_streak = 0
                        feedback += ("\n\nATTENTION : trois erreurs de suite. Lis attentivement le message d'erreur, "
                                     "vérifie tes hypothèses (chemin, nom, version, droits) ou prends une autre approche.")
                    if len(recent_calls) == REPEAT_LIMIT and len(set(recent_calls)) == 1:
                        feedback += (f"\n\nATTENTION : tu viens de faire {REPEAT_LIMIT} fois exactement la même "
                                     "action. Elle ne te fait pas avancer : change d'approche.")
                        recent_calls.clear()
                        await on_event("progress", "Boucle détectée (même action répétée) — je change d'approche.")
                    messages.append({"role": "user", "content": feedback})
            except asyncio.CancelledError:
                state["status"] = "stopped"
                try:
                    await on_event("stopped", "Tâche arrêtée par l'utilisateur.")
                except Exception:
                    pass
            except Exception as e:
                state["status"] = "error"
                await on_event("error", str(e))
            finally:
                if state["status"] == "running":
                    state["status"] = "stopped"
                self._save(task_id, state)
                self.active.pop(task_id, None)
                self._update_keep_awake()

        entry["task"] = asyncio.create_task(runner())
        return state

    @staticmethod
    def _parse_plan(text: str) -> list[dict]:
        out = []
        for line in text.splitlines():
            m = re.match(r"\s*[-*\d.)]*\s*\[( |x|X|✓)\]\s*(.+)", line)
            if m:
                out.append({"text": m.group(2).strip()[:200], "done": m.group(1) != " "})
        return out[:20]

    def send_message(self, task_id: str, text: str) -> dict:
        entry = self.active.get(task_id)
        if not entry:
            return {"error": "Cette tâche ne tourne pas : relance-la avec la nouvelle consigne."}
        entry["inbox"].append(text.strip()[:4000])
        return {"result": "Consigne transmise : elle sera lue à la prochaine étape."}

    # ---------- Journal d'apprentissage (sujets, axes choisis par l'utilisateur, révisions) ----------

    def _learning_path(self) -> Path:
        return self.tasks_dir.parent / "memory" / "apprentissage.json"

    def learning_journal(self) -> dict:
        try:
            return json.loads(self._learning_path().read_text(encoding="utf-8"))
        except Exception:
            return {"focus": "", "topics": []}

    def _save_learning(self, data: dict):
        p = self._learning_path()
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")

    def set_learning_focus(self, focus: str) -> dict:
        data = self.learning_journal()
        data["focus"] = focus.strip()[:500]
        self._save_learning(data)
        entry = self.active.get(LEARNING_TASK_ID)
        if entry and focus.strip():
            entry["inbox"].append(f"Nouveaux axes d'apprentissage choisis par l'utilisateur : {focus.strip()}")
        return {"result": "Axes d'apprentissage enregistrés."}

    def record_learning(self, topic: str, text: str):
        data = self.learning_journal()
        data.setdefault("topics", []).append({"t": time.time(), "topic": topic[:120], "text": text[:1500], "reviews": 0})
        data["topics"] = data["topics"][-500:]
        self._save_learning(data)

    def learning_context(self) -> str:
        data = self.learning_journal()
        out = ""
        if data.get("focus"):
            out += ("\n\nAXES CHOISIS PAR L'UTILISATEUR (priorité, mais varie les angles) : " + data["focus"])
        seen = [t["topic"] for t in data.get("topics", [])[-40:]]
        if seen:
            out += "\n\nSujets déjà étudiés récemment (ne les refais pas, sauf en révision) : " + "; ".join(seen)
        return out

    def review_prompt(self) -> str:
        data = self.learning_journal()
        topics = data.get("topics", [])
        if not topics:
            return "Teste-toi sur ce que tu viens d'apprendre."
        # Le sujet le moins révisé et le plus ancien
        pick = min(range(len(topics)), key=lambda i: (topics[i].get("reviews", 0), topics[i]["t"]))
        topics[pick]["reviews"] = topics[pick].get("reviews", 0) + 1
        self._save_learning(data)
        t = topics[pick]
        return (f"reprends le sujet « {t['topic']} » (ta note : {t['text'][:400]}). Pose-toi 3 questions, vérifie tes réponses "
                "avec une source ou du code, corrige ta mémoire si besoin, puis déclare <learned> avec ce que la révision t'a appris.")

    # ---------- Mode apprentissage libre ----------

    def is_learning_active(self) -> bool:
        return LEARNING_TASK_ID in self.active

    def start_learning_mode(self, max_steps: int = 100000, time_budget_seconds: int = 2592000,
                            cycle_pause_seconds: float = 2.0, infinite: bool = False, focus: str | None = None) -> dict:
        """Exploration libre et continue. Avec infinite=True, aucune limite : seul l'utilisateur l'arrête."""
        if self.is_learning_active():
            return {"error": "Le mode apprentissage tourne déjà."}
        if focus is not None:
            self.set_learning_focus(focus)
        return self.start_task(
            LEARNING_TASK_ID,
            goal="Explore librement, apprends de nouvelles choses, teste ce que tu apprends en code "
                 "quand c'est pertinent, et mémorise ce que tu retiens. Choisis toi-même tes sujets.",
            max_steps=max_steps, time_budget_seconds=time_budget_seconds,
            system_prompt=LEARNING_SYSTEM_PROMPT, mode="learning",
            cycle_pause_seconds=cycle_pause_seconds, infinite=infinite,
        )

    def stop_learning_mode(self) -> bool:
        return self.stop_task(LEARNING_TASK_ID)

    # ---------- Redémarrage ----------

    def resume_unfinished_on_boot(self, auto_resume: bool = True):
        """Appelé au chargement : repère les tâches qui tournaient quand le serveur s'est arrêté.
        Les tâches sans limite (et le mode apprentissage) seront reprises depuis leur carnet de bord
        dès que le serveur est prêt (voir start_pending_resumes) ; les autres sont marquées interrompues."""
        for state in self.list_tasks():
            if state.get("status") != "running":
                continue
            if auto_resume and (state.get("infinite") or state.get("mode") == "learning"):
                self._pending_resume.append(state)
            else:
                state["status"] = "interrupted_by_restart"
                self._save(state["id"], state)

    def start_pending_resumes(self) -> int:
        count = 0
        for state in self._pending_resume:
            prompt = LEARNING_SYSTEM_PROMPT if state.get("mode") == "learning" else None
            self.start_task(state["id"], state["goal"], system_prompt=prompt, mode=state.get("mode", "task"),
                            cycle_pause_seconds=state.get("cycle_pause", 0),
                            infinite=bool(state.get("infinite")), resume_state=state)
            count += 1
        self._pending_resume = []
        return count

    # ---------- Planification, nettoyage, journal ----------

    def schedule_task(self, task_id: str, goal: str, start_at: float, infinite: bool = False) -> dict:
        state = {"id": task_id, "goal": goal, "mode": "task", "status": "scheduled", "log": [], "infinite": infinite,
                 "steps": 0, "scheduled_at": float(start_at), "created_at": time.time(), "updated_at": time.time(), "remote": REMOTE.get()}
        self._save(task_id, state)
        return state

    def start_due_scheduled(self):
        now = time.time()
        for t in self.list_tasks():
            if t.get("status") == "scheduled" and t.get("scheduled_at", 0) <= now and t["id"] not in self.active:
                REMOTE.set(t.get("remote") or "")
                self.start_task(t["id"], t["goal"], infinite=bool(t.get("infinite")))
                REMOTE.set("")

    def delete_task(self, task_id: str) -> dict:
        if task_id in self.active:
            return {"error": "Arrête d'abord la tâche."}
        if not self._path(task_id).exists():
            return {"error": "Tâche introuvable."}
        for p in (self._path(task_id), self.tasks_dir / f"{task_id}.log.jsonl", self.notebook_path(task_id)):
            try:
                p.unlink()
            except FileNotFoundError:
                pass
        return {"result": "Tâche supprimée."}

    def clear_finished(self) -> dict:
        n = 0
        for t in self.list_tasks():
            if t.get("status") in ("done", "stopped", "error", "timeout") and t.get("mode") != "learning" \
                    and not str(t["id"]).startswith("routine_") and t["id"] not in self.active:
                self.delete_task(t["id"])
                n += 1
        return {"result": f"{n} tâche(s) terminée(s) effacée(s)."}

    def events(self, task_id: str, limit: int = 200) -> list[dict]:
        p = self.tasks_dir / f"{task_id}.log.jsonl"
        if not p.exists():
            st = self.get_task(task_id)
            return (st or {}).get("log", [])[-limit:]
        lines = p.read_text(encoding="utf-8", errors="replace").splitlines()[-limit:]
        out = []
        for line in lines:
            try:
                out.append(json.loads(line))
            except Exception:
                pass
        return out

    def resume_task(self, task_id: str) -> dict:
        """Reprise manuelle d'une tâche interrompue ou arrêtée, depuis son carnet de bord."""
        state = self.get_task(task_id)
        if not state:
            return {"error": "Tâche introuvable."}
        if task_id in self.active:
            return {"error": "Cette tâche tourne déjà."}
        if not state.get("infinite"):
            state["steps"] = 0  # une reprise manuelle repart avec un budget d'étapes neuf
        prompt = LEARNING_SYSTEM_PROMPT if state.get("mode") == "learning" else None
        return self.start_task(task_id, state["goal"], system_prompt=prompt, mode=state.get("mode", "task"),
                               cycle_pause_seconds=state.get("cycle_pause", 0),
                               infinite=bool(state.get("infinite")), resume_state=state)
