"""
Routines : des tâches récurrentes que l'agent (ou toi) programme, et qui se relancent toutes seules
à intervalle régulier comme tâches de fond — c'est ce qui permet à l'agent de s'auto-gérer :
« vérifie mes emails toutes les heures et résume ce qui est important », « fais une veille sur tel
sujet chaque matin », « relis ton journal d'apprentissage chaque soir et range ta mémoire »...

Stockées dans routines.json, donc elles survivent aux redémarrages. Chaque exécution apparaît
dans l'onglet Tâches et dans le flux d'activité, exactement comme une tâche lancée à la main.
"""
import asyncio
import json
import re
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path

JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
MOMENTS = {"matin": "08:00", "midi": "12:00", "après-midi": "14:00", "apres-midi": "14:00", "soir": "20:00", "nuit": "23:00"}


def parse_schedule(text: str) -> dict:
    """« chaque matin à 8h résume mes mails » → {"at": "08:00", "days": [0..6], "goal": "résume mes mails", "human": "chaque jour à 08:00"}.
    Comprend : chaque jour / tous les jours / chaque matin|midi|soir / en semaine / le week-end / le lundi (et les autres jours,
    plusieurs possibles) / à 7h30, 18h, 9 h 15 / toutes les N minutes|heures / toutes les heures."""
    t = " " + (text or "").strip() + " "
    low = t.lower()
    out = {"at": None, "days": None, "every_minutes": None}
    cut = []
    m = re.search(r"\b(toutes les|chaque)\s+(\d+)\s*(min(?:ute)?s?|h(?:eures?)?)\b", low)
    if m:
        n = int(m.group(2)); out["every_minutes"] = n * (60 if m.group(3).startswith("h") else 1); cut.append(m.group(0))
    elif re.search(r"\b(toutes les heures|chaque heure)\b", low):
        out["every_minutes"] = 60; cut.append(re.search(r"\b(toutes les heures|chaque heure)\b", low).group(0))
    m = re.search(r"\b(?:à|a|vers)\s*(\d{1,2})\s*(?:h|:|heures?)\s*(\d{2})?\b", low)
    if m:
        out["at"] = f"{int(m.group(1)) % 24:02d}:{int(m.group(2) or 0):02d}"; cut.append(m.group(0))
    for k, v in MOMENTS.items():
        m = re.search(rf"\b(?:chaque|tous les|le|du|ce)\s+{k}s?\b", low)
        if m:
            out["at"] = out["at"] or v; cut.append(m.group(0)); break
    days = set()
    if re.search(r"\ben semaine\b|\bdu lundi au vendredi\b|\bjours ouvrés\b", low):
        days |= {0, 1, 2, 3, 4}; cut += [x for x in ("en semaine", "du lundi au vendredi", "jours ouvrés") if x in low]
    if re.search(r"\b(le |les )?week-?end\b", low):
        days |= {5, 6}; cut.append(re.search(r"\b(le |les )?week-?end\b", low).group(0))
    for i, j in enumerate(JOURS):
        m = re.search(rf"\b(?:le |les |chaque |tous les )?{j}s?\b", low)
        if m:
            days.add(i); cut.append(m.group(0))
    m = re.search(r"\b(chaque jour|tous les jours|quotidiennement|chaque matin|chaque soir)\b", low)
    if m:
        cut.append(m.group(0))
    if days:
        out["days"] = sorted(days)
    if out["at"] and out["days"] is None:
        out["days"] = list(range(7))
    goal = t
    for c in sorted(set(cut), key=len, reverse=True):
        goal = re.sub(re.escape(c), " ", goal, flags=re.I)
    goal = re.sub(r"^\s*(,|et|puis|pour|de|d')\s+", " ", goal)
    goal = re.sub(r"\s{2,}", " ", goal).strip(" ,.;:-")
    out["goal"] = goal[:1:].upper() + goal[1:] if goal else ""
    out["human"] = human_schedule(out)
    out["ok"] = bool(out["goal"]) and bool(out["at"] or out["every_minutes"])
    return out


def human_schedule(r: dict) -> str:
    if r.get("at"):
        d = r.get("days") or list(range(7))
        if len(d) == 7:
            jours = "chaque jour"
        elif d == [0, 1, 2, 3, 4]:
            jours = "en semaine"
        elif d == [5, 6]:
            jours = "le week-end"
        else:
            jours = "le " + ", ".join(JOURS[i] for i in d)
        hh, mm = map(int, r["at"].split(":"))
        return f"{jours} à {hh} h" + (f" {mm:02d}" if mm else "")
    n = int(r.get("every_minutes") or 60)
    return f"toutes les {n // 60} h" if n % 60 == 0 and n >= 120 else ("toutes les heures" if n == 60 else f"toutes les {n} min")


def next_run(r: dict, now: float | None = None) -> float:
    now = now or time.time()
    if r.get("at"):
        hh, mm = map(int, r["at"].split(":"))
        days = r.get("days") or list(range(7))
        base = datetime.fromtimestamp(now)
        for k in range(8):
            d = (base + timedelta(days=k)).replace(hour=hh, minute=mm, second=0, microsecond=0)
            if d.weekday() in days and d.timestamp() > max(now - 1, r.get("last_run", 0)):
                return d.timestamp()
        return now + 86400
    return r.get("last_run", 0) + int(r.get("every_minutes", 60)) * 60


class RoutineScheduler:
    def __init__(self, autonomous_runner, store_path: str, check_every_seconds: int = 30):
        self.runner = autonomous_runner
        self.path = Path(store_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if not self.path.exists():
            self.path.write_text("[]", encoding="utf-8")
        self.check_every = check_every_seconds
        self._loop_task = None

    def _load(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def _save(self, routines: list[dict]):
        self.path.write_text(json.dumps(routines, ensure_ascii=False, indent=2), encoding="utf-8")

    def list_routines(self) -> list[dict]:
        out = self._load()
        for r in out:
            r["human"] = human_schedule(r)
            r["next_run"] = next_run(r)
        return out

    def add_routine(self, goal: str, every_minutes: int, name: str = "", at: str | None = None, days=None) -> str:
        every_minutes = max(5, int(every_minutes or 60))  # plancher : évite de saturer le GPU par erreur
        if at and not re.fullmatch(r"\d{2}:\d{2}", str(at)):
            at = None
        days = sorted({int(d) for d in days if 0 <= int(d) <= 6}) if days else None
        routines = self._load()
        routine = {
            "id": str(uuid.uuid4())[:8],
            "name": name or goal[:50],
            "goal": goal,
            "every_minutes": every_minutes,
            "at": at,
            "days": days if at else None,
            "enabled": True,
            "last_run": 0 if not at else time.time(),   # une routine « à 8 h » attend sa prochaine heure
            "created_at": time.time(),
        }
        routines.append(routine)
        self._save(routines)
        return f"Routine '{routine['name']}' créée (id {routine['id']}), {human_schedule(routine)}."

    def remove_routine(self, routine_id: str) -> str:
        routines = self._load()
        kept = [r for r in routines if r["id"] != routine_id]
        if len(kept) == len(routines):
            return f"Routine introuvable : {routine_id}"
        self._save(kept)
        return f"Routine {routine_id} supprimée."

    def toggle_routine(self, routine_id: str, enabled: bool) -> str:
        routines = self._load()
        for r in routines:
            if r["id"] == routine_id:
                r["enabled"] = bool(enabled)
                self._save(routines)
                return f"Routine {routine_id} {'activée' if enabled else 'mise en pause'}."
        return f"Routine introuvable : {routine_id}"

    def run_now(self, routine_id: str) -> str:
        routines = self._load()
        r = next((x for x in routines if x["id"] == routine_id), None)
        if not r:
            return f"Routine introuvable : {routine_id}"
        task_id = f"routine_{r['id']}"
        if task_id in self.runner.active:
            return "Elle tourne déjà."
        self.runner.start_task(task_id, f"[Routine « {r['name']} »] {r['goal']}")
        r["last_run"] = time.time()
        self._save(routines)
        return f"Routine « {r['name']} » lancée."

    async def _tick(self):
        try:
            self.runner.start_due_scheduled()   # tâches programmées pour plus tard
        except Exception:
            pass
        now = time.time()
        routines = self._load()
        changed = False
        for r in routines:
            if not r.get("enabled"):
                continue
            task_id = f"routine_{r['id']}"
            if task_id in self.runner.active:
                continue  # l'exécution précédente tourne encore : on ne double pas
            if (r.get("at") and now >= next_run(r, r.get("last_run", 0) + 1)) or \
                    (not r.get("at") and now - r.get("last_run", 0) >= r["every_minutes"] * 60):
                self.runner.start_task(task_id, f"[Routine « {r['name']} »] {r['goal']}")
                r["last_run"] = now
                changed = True
        if changed:
            self._save(routines)

    def start(self):
        async def loop():
            while True:
                try:
                    await self._tick()
                except Exception:
                    pass
                await asyncio.sleep(self.check_every)

        self._loop_task = asyncio.create_task(loop())
