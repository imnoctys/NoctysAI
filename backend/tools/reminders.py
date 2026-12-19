"""Rappels : « rappelle-moi dans 20 minutes de sortir le linge », « demain à 9 h : appeler le garage ».

Stockés dans memory/reminders.json. Le serveur vérifie toutes les 10 secondes ce qui est dû et l'envoie
à l'interface (notification + son + voix si activée). Un rappel dû pendant que l'app est fermée est
livré dès la réouverture, marqué « en retard ».
"""
from __future__ import annotations

import json
import re
import threading
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path

UNITS = {"s": 1, "sec": 1, "seconde": 1, "secondes": 1, "min": 60, "mn": 60, "minute": 60, "minutes": 60,
         "h": 3600, "heure": 3600, "heures": 3600, "j": 86400, "jour": 86400, "jours": 86400,
         "semaine": 604800, "semaines": 604800}
DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]


def parse_when(when: str, now: datetime | None = None) -> datetime | None:
    """Comprend : ISO (2026-12-24T09:00), « dans 10 min », « dans 1 h 30 », « 18h30 », « à 9h »,
    « demain 8h », « après-demain », « lundi 14h », « 25/12 10h », « ce soir », « midi »."""
    now = now or datetime.now()
    t = str(when or "").strip().lower().replace("’", "'")
    if not t:
        return None
    try:
        d = datetime.fromisoformat(t.replace("z", ""))
        return d.replace(tzinfo=None)
    except ValueError:
        pass
    words = {"un": 1, "une": 1, "deux": 2, "trois": 3, "quatre": 4, "cinq": 5, "six": 6, "dix": 10, "quinze": 15,
             "vingt": 20, "trente": 30, "quarante": 40, "cinquante": 50}
    t = re.sub(r"\bun quart d'heure\b", "15 min", t)
    t = re.sub(r"\b(" + "|".join(words) + r")\s+(?=(secondes?|minutes?|min|heures?|jours?|semaines?)\b)",
               lambda m: f"{words[m.group(1)]} ", t)
    # Durées relatives : « dans 2 h 15 », « dans 1h30 », « 10 minutes », « +30min »
    relative = t.startswith(("dans", "+", "d'ici", "d’ici")) or (
        re.search(r"\d\s*(secondes?|sec|minutes?|min|mn|jours?|semaines?)\b", t) and not re.search(r"\d\s*(h|:)\s*\d", t))
    if relative:
        m = re.search(r"(\d+)\s*h\s*(\d{1,2})\b", t)
        if m:
            return now + timedelta(hours=int(m.group(1)), minutes=int(m.group(2)))
        rel = re.findall(r"(\d+(?:[.,]\d+)?)\s*(secondes?|sec|s|minutes?|min|mn|heures?|h|jours?|j|semaines?)\b", t)
        secs = sum(float(n.replace(",", ".")) * UNITS[u] for n, u in rel)
        if "demi-heure" in t or "demi heure" in t:
            secs += 1800
        return now + timedelta(seconds=secs) if secs > 0 else None
    # Jour
    day = now.date()
    if "après-demain" in t or "apres-demain" in t or "après demain" in t:
        day = day + timedelta(days=2)
    elif "demain" in t:
        day = day + timedelta(days=1)
    else:
        for i, name in enumerate(DAYS):
            if re.search(rf"\b{name}\b", t):
                delta = (i - now.weekday()) % 7 or 7
                day = day + timedelta(days=delta)
                break
        m = re.search(r"\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b", t)
        if m:
            y = int(m.group(3)) if m.group(3) else now.year
            y = y + 2000 if y < 100 else y
            try:
                day = datetime(y, int(m.group(2)), int(m.group(1))).date()
                if not m.group(3) and day < now.date():
                    day = day.replace(year=y + 1)
            except ValueError:
                return None
    # Heure
    hour = minute = None
    m = re.search(r"\b(\d{1,2})\s*(?:h|:)\s*(\d{2})?\b", t)
    if m:
        hour, minute = int(m.group(1)), int(m.group(2) or 0)
    elif "midi" in t:
        hour, minute = 12, 0
    elif "minuit" in t:
        hour, minute = 0, 0
    elif "ce soir" in t or t.endswith("soir"):
        hour, minute = 20, 0
    elif "matin" in t:
        hour, minute = 9, 0
    elif "après-midi" in t or "aprem" in t:
        hour, minute = 15, 0
    if hour is None:
        if day == now.date():
            return None
        hour, minute = 9, 0
    if hour > 23 or minute > 59:
        return None
    d = datetime.combine(day, datetime.min.time()).replace(hour=hour, minute=minute)
    if d <= now and day == now.date() and not re.search(r"aujourd", t):
        d += timedelta(days=1)   # « à 8h » alors qu'il est 10h : demain 8h
    return d


def human(d: datetime, now: datetime | None = None) -> str:
    now = now or datetime.now()
    diff = (d - now).total_seconds()
    hm = d.strftime("%H:%M")
    if d.date() == now.date():
        when = f"aujourd'hui à {hm}"
    elif d.date() == (now + timedelta(days=1)).date():
        when = f"demain à {hm}"
    else:
        when = f"le {DAYS[d.weekday()]} {d.strftime('%d/%m')} à {hm}"
    if 0 < diff < 3600:
        when += f" (dans {max(1, round(diff / 60))} min)"
    return when


class Reminders:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.lock = threading.Lock()
        self.items: list[dict] = []
        try:
            self.items = json.loads(self.path.read_text(encoding="utf-8")).get("items", [])
        except Exception:
            self.items = []

    def _save(self):
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(json.dumps({"items": self.items}, ensure_ascii=False, indent=1), encoding="utf-8")
        except Exception:
            pass

    def add(self, text: str, when: str, repeat: str = "") -> dict:
        text = str(text or "").strip()[:300]
        if not text:
            return {"error": "Que dois-je te rappeler ?"}
        d = parse_when(when)
        if not d:
            return {"error": f"Je ne comprends pas « {when} ». Exemples : « dans 20 min », « 18h30 », « demain 9h », « lundi 14h », « 25/12 10h »."}
        if d < datetime.now() - timedelta(seconds=5):
            return {"error": "Cette heure est déjà passée."}
        repeat = repeat if repeat in ("", "jour", "semaine") else ""
        it = {"id": uuid.uuid4().hex[:8], "text": text, "at": d.isoformat(timespec="seconds"),
              "repeat": repeat, "created": datetime.now().isoformat(timespec="seconds"), "done": False}
        with self.lock:
            self.items.append(it)
            self.items.sort(key=lambda x: x["at"])
            self._save()
        return {**it, "human": human(d)}

    def list(self, include_done: bool = False) -> list[dict]:
        now = datetime.now()
        out = []
        for it in self.items:
            if it.get("done") and not include_done:
                continue
            try:
                out.append({**it, "human": human(datetime.fromisoformat(it["at"]), now)})
            except Exception:
                continue
        return out

    def cancel(self, rid: str) -> bool:
        with self.lock:
            n = len(self.items)
            self.items = [x for x in self.items if x["id"] != rid]
            self._save()
            return len(self.items) != n

    def snooze(self, rid: str, minutes: int = 10) -> dict | None:
        with self.lock:
            for it in self.items:
                if it["id"] == rid:
                    it["at"] = (datetime.now() + timedelta(minutes=max(1, int(minutes)))).isoformat(timespec="seconds")
                    it["done"] = False
                    self.items.sort(key=lambda x: x["at"])
                    self._save()
                    return it
        return None

    def due(self) -> list[dict]:
        """Rappels arrivés à échéance (à livrer). Ne les marque pas : appeler delivered() une fois envoyés."""
        now = datetime.now()
        out = []
        for it in self.items:
            if it.get("done"):
                continue
            try:
                at = datetime.fromisoformat(it["at"])
            except Exception:
                continue
            if at <= now:
                out.append({**it, "late": (now - at).total_seconds() > 120})
        return out

    def delivered(self, rid: str):
        with self.lock:
            for it in self.items:
                if it["id"] == rid:
                    if it.get("repeat"):
                        step = timedelta(days=1 if it["repeat"] == "jour" else 7)
                        at = datetime.fromisoformat(it["at"])
                        while at <= datetime.now():
                            at += step
                        it["at"] = at.isoformat(timespec="seconds")
                    else:
                        it["done"] = True
                        it["done_at"] = datetime.now().isoformat(timespec="seconds")
            # on garde les 50 derniers rappels faits, pour l'historique
            done = [x for x in self.items if x.get("done")]
            if len(done) > 50:
                drop = {x["id"] for x in sorted(done, key=lambda x: x.get("done_at", ""))[:-50]}
                self.items = [x for x in self.items if x["id"] not in drop]
            self.items.sort(key=lambda x: x["at"])
            self._save()

    # --- outils pour l'IA ---
    def tool_add(self, text: str = "", when: str = "", repeat: str = "") -> str:
        r = self.add(text, when, repeat)
        if r.get("error"):
            return "ÉCHEC : " + r["error"]
        return f"Rappel enregistré pour {r['human']} : « {r['text']} »" + (f" (chaque {repeat})" if repeat else "") + f" [id {r['id']}]."

    def tool_list(self) -> str:
        items = self.list()
        if not items:
            return "Aucun rappel prévu."
        return "Rappels prévus :\n" + "\n".join(f"- [{x['id']}] {x['human']} : {x['text']}" + (f" (chaque {x['repeat']})" if x.get("repeat") else "") for x in items)

    def tool_cancel(self, id: str = "") -> str:
        return "Rappel supprimé." if self.cancel(str(id)) else "ÉCHEC : aucun rappel avec cet id (voir list_reminders)."
