"""
Quotidien : recettes (tâches à refaire en un clic, avec des {paramètres}), fil des nouvelles de l'IA
(ce qu'elle a fini, trouvé, surveillé), capture rapide et suggestions d'automatisation.
"""
import json
import re
import threading
import time
import uuid
from pathlib import Path

WMO = {0: "ciel dégagé", 1: "plutôt dégagé", 2: "partiellement nuageux", 3: "couvert", 45: "brouillard", 48: "brouillard givrant",
       51: "bruine légère", 53: "bruine", 55: "bruine forte", 61: "pluie légère", 63: "pluie", 65: "forte pluie", 66: "pluie verglaçante",
       67: "pluie verglaçante", 71: "neige légère", 73: "neige", 75: "forte neige", 77: "grains de neige", 80: "averses", 81: "averses",
       82: "fortes averses", 85: "averses de neige", 86: "averses de neige", 95: "orage", 96: "orage et grêle", 99: "orage et grêle"}


def weather_label(code) -> str:
    try:
        return WMO.get(int(code), "")
    except Exception:
        return ""


class _Store:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()

    def _load(self) -> list:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return []

    def _save(self, items: list):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self.path)


class Recipes(_Store):
    """Une recette = une demande que tu refais souvent, avec des trous à remplir : « Résume {sujet} en {n} points »."""

    @staticmethod
    def params(prompt: str) -> list[str]:
        out = []
        for p in re.findall(r"\{([^{}]{1,30})\}", prompt or ""):
            p = p.strip()
            if p and p not in out:
                out.append(p)
        return out[:8]

    def list(self) -> list[dict]:
        items = self._load()
        for it in items:
            it["params"] = self.params(it.get("prompt", ""))
        return sorted(items, key=lambda x: (-x.get("pinned", 0), -x.get("last", 0), x.get("name", "")))

    def save(self, d: dict) -> dict:
        name, prompt = str(d.get("name", "")).strip()[:60], str(d.get("prompt", "")).strip()[:4000]
        if not prompt:
            return {"error": "Écris la demande de la recette."}
        with self._lock:
            items = self._load()
            it = next((x for x in items if d.get("id") and x["id"] == d["id"]), None)
            if not it:
                it = {"id": uuid.uuid4().hex[:8], "runs": 0, "last": 0, "created": time.time()}
                items.append(it)
            it.update({"name": name or prompt[:40], "prompt": prompt, "emoji": str(d.get("emoji") or "⚡")[:4],
                       "mode": d.get("mode") if d.get("mode") in ("chat", "task") else "chat", "pinned": 1 if d.get("pinned") else 0})
            self._save(items[:200])
        return {"ok": True, "item": dict(it, params=self.params(it["prompt"]))}

    def used(self, rid: str) -> dict:
        with self._lock:
            items = self._load()
            for it in items:
                if it["id"] == rid:
                    it["runs"] = it.get("runs", 0) + 1
                    it["last"] = time.time()
            self._save(items)
        return {"ok": True}

    def delete(self, rid: str) -> bool:
        with self._lock:
            items = self._load()
            kept = [x for x in items if x["id"] != rid]
            self._save(kept)
            return len(kept) != len(items)


class Feed(_Store):
    """Les nouvelles de l'IA : une tâche finie, un prix qui baisse, un résumé de routine, une chose à te signaler."""

    def add(self, title: str, body: str = "", kind: str = "info", link: str = "") -> dict:
        it = {"id": uuid.uuid4().hex[:8], "t": time.time(), "title": str(title)[:120], "body": str(body)[:1500],
              "kind": kind if kind in ("info", "done", "alert", "watch", "routine") else "info", "link": str(link)[:300], "read": False}
        with self._lock:
            items = self._load()
            items.insert(0, it)
            self._save(items[:150])
        return it

    def list(self) -> list[dict]:
        return self._load()

    def mark_read(self, nid=None):
        with self._lock:
            items = self._load()
            for it in items:
                if nid is None or it["id"] == nid:
                    it["read"] = True
            self._save(items)


REMIND_RX = re.compile(r"^\s*(rappelle[- ]moi|rappel\s*:|n'oublie pas de me rappeler|pense à me rappeler)\b", re.I)
ROUTINE_RX = re.compile(r"\b(chaque|tous les|toutes les|en semaine|le week-?end)\b", re.I)


def capture_kind(text: str) -> str:
    if REMIND_RX.search(text):
        return "reminder"
    if ROUTINE_RX.search(text):
        return "routine"
    return "chat"


def split_reminder(text: str) -> tuple[str, str]:
    """« Rappelle-moi demain à 9h d'appeler Léa » → (« demain à 9h », « appeler Léa »)."""
    t = REMIND_RX.sub("", text).strip(" ,:")
    m = re.search(r"\b(?:de |d'|qu'|que )(.+)$", t)
    when, what = (t[:m.start()], m.group(1)) if m else (t, t)
    m2 = re.search(r"((?:aujourd'hui|demain|après-demain|ce soir|ce matin|cet après-midi|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|dans \d+\s*\w+|à \d{1,2}\s*h\s*\d{0,2}|\d{1,2}/\d{1,2})[^,]*)", when or t, re.I)
    when = (m2.group(1) if m2 else when).strip(" ,")
    return when or "dans 1 heure", what.strip(" ,.") or t


def suggestions(activity: list[dict], routines: list[dict], recipes: list[dict]) -> list[dict]:
    """Repère ce que tu fais faire souvent à l'IA et propose d'en faire une routine ou une recette."""
    out = []
    seen = {}
    for r in activity:
        if r["tool"] in ("web_do", "research", "email_search", "web_search", "check_prices"):
            key = (r["tool"], re.sub(r"\d+", "#", r.get("args", ""))[:60])
            seen[key] = seen.get(key, 0) + 1
    for (tool, args), n in sorted(seen.items(), key=lambda x: -x[1])[:3]:
        if n >= 3:
            out.append({"kind": "routine", "text": f"Tu as demandé {n} fois « {args[:70]} » ({tool}) : en faire une routine ?", "seed": args})
    if not routines:
        out.append({"kind": "routine", "text": "Un résumé chaque matin (mails, météo, agenda) ?", "seed": "chaque matin à 8h résume mes mails importants et la météo"})
    if not recipes:
        out.append({"kind": "recipe", "text": "Garde tes demandes fréquentes en recettes : « Résume {sujet} en 5 points ».", "seed": "Résume {sujet} en 5 points clairs"})
    return out[:4]
