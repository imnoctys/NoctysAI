"""Scènes (plusieurs gestes sur le PC d'une seule touche) et minuteur d'arrêt.

Une scène ne contient que des étapes de la liste fermée ci-dessous : celles de tools/pc_actions.py et quelques réglages de NoctysAI. Ni commande,
ni chemin de programme, ni texte tapé : un fichier de scènes trafiqué ne peut rien lancer d'autre. Banque, mots de passe et bouton d'arrêt
restent protégés, puisque chaque étape passe par PCActions.
"""
from __future__ import annotations

import asyncio
import inspect
import json
import re
import threading
import time
from pathlib import Path

from tool_docs import plain

# étape : (phrase affichée, type de valeur)
STEPS = {
    "media_pause": ("Mettre en pause ce qui joue", ""),
    "media_play": ("Reprendre la lecture", ""),
    "volume_set": ("Régler le volume", "pourcent"),
    "app_open": ("Ouvrir une application", "appli"),
    "app_close": ("Fermer une application", "appli"),
    "open_url": ("Ouvrir un lien", "lien"),
    "show_desktop": ("Afficher le bureau", ""),
    "desk": ("Personnage sur le bureau", "oui"),
    "free": ("Libérer la carte graphique", ""),
    "awake": ("Garder le PC et l'écran allumés", "oui"),
    "timer": ("Minuteur d'arrêt", "minuteur"),
    "lock_pc": ("Verrouiller le PC", ""),
}
DEFAULTS = [
    {"id": "film", "name": "Film", "icon": "film", "steps": [{"do": "volume_set", "value": 50}, {"do": "desk", "value": False}, {"do": "free"}, {"do": "awake", "value": True}]},
    {"id": "jeu", "name": "Jeu", "icon": "manette", "steps": [{"do": "desk", "value": False}, {"do": "free"}, {"do": "volume_set", "value": 60}]},
    {"id": "travail", "name": "Travail", "icon": "bureau", "steps": [{"do": "media_pause"}, {"do": "volume_set", "value": 25}, {"do": "show_desktop"}]},
    {"id": "nuit", "name": "Bonne nuit", "icon": "lune", "steps": [{"do": "media_pause"}, {"do": "volume_set", "value": 15}, {"do": "awake", "value": False}, {"do": "timer", "what": "veille", "value": 5}]},
]
ICONS = ("film", "manette", "bureau", "lune", "musique", "soleil", "cafe", "etoile", "maison", "eclair")
WHAT = {"eteindre": "s'éteint", "veille": "se met en veille", "redemarrer": "redémarre"}


def clean_step(s) -> dict | None:
    if not isinstance(s, dict) or s.get("do") not in STEPS:
        return None
    do, kind, v = s["do"], STEPS[s["do"]][1], s.get("value")
    out: dict = {"do": do}
    if kind == "pourcent":
        out["value"] = max(0, min(100, int(float(v or 0))))
    elif kind == "oui":
        out["value"] = bool(v)
    elif kind == "appli":
        out["value"] = str(v or "").strip()[:80]
        if not out["value"]:
            return None
    elif kind == "lien":
        out["value"] = str(v or "").strip()[:2000]
        if not re.match(r"https?://", out["value"]):
            return None
    elif kind == "minuteur":
        out.update(what=s.get("what") if s.get("what") in WHAT else "veille", value=max(1, min(720, int(float(v or 30)))))
    return out


class Scenes:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()

    def list(self) -> list[dict]:
        try:
            items = json.loads(self.path.read_text(encoding="utf-8"))
            assert isinstance(items, list)
        except (OSError, ValueError, AssertionError):
            return [json.loads(json.dumps(x)) for x in DEFAULTS]
        return items

    def save(self, items) -> list[dict]:
        out, seen = [], set()
        for it in (items if isinstance(items, list) else [])[:24]:
            name = str((it or {}).get("name") or "").strip()[:40]
            steps = [c for c in (clean_step(s) for s in (it.get("steps") or [])[:15]) if c]
            if not name or not steps:
                continue
            sid = re.sub(r"[^a-z0-9]+", "-", plain(str(it.get("id") or name))).strip("-")[:30] or f"scene-{len(out) + 1}"
            while sid in seen:
                sid += "-2"
            seen.add(sid)
            out.append({"id": sid, "name": name, "icon": it.get("icon") if it.get("icon") in ICONS else "etoile", "steps": steps})
        with self._lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
        return out

    def reset(self) -> list[dict]:
        self.path.unlink(missing_ok=True)
        return self.list()

    def find(self, name: str) -> dict | None:
        w = plain(name).strip()
        items = self.list()
        return next((x for x in items if w in (x["id"], plain(x["name"]))), None) or next((x for x in items if w and (w in plain(x["name"]) or plain(x["name"]) in w)), None)

    @staticmethod
    def describe(step: dict) -> str:
        do, v = step["do"], step.get("value")
        return {"volume_set": f"Volume à {v} %", "app_open": f"Ouvrir {v}", "app_close": f"Fermer {v}", "open_url": f"Ouvrir {v}",
                "desk": "Montrer le personnage" if v else "Ranger le personnage", "awake": "Garder le PC allumé" if v else "Veille normale",
                "timer": f"{'Éteindre' if step.get('what') == 'eteindre' else 'Redémarrer' if step.get('what') == 'redemarrer' else 'Mettre en veille'} dans {v} min"
                }.get(do) or STEPS[do][0]

    async def run(self, scene: dict, act, handlers: dict) -> dict:
        """act(action, args) : une action de PCActions. handlers : desk, free, awake, timer. Une étape ratée n'arrête pas les autres."""
        done, failed = [], []
        for st in scene["steps"]:
            st = clean_step(st)
            if not st:
                continue
            do, label = st["do"], self.describe(st)
            try:
                if do in handlers:
                    r = handlers[do](st)
                    r = await r if inspect.isawaitable(r) else r
                else:
                    r = await asyncio.to_thread(act, do, {"value": st.get("value"), "target": st.get("value"), "url": st.get("value")})
                if isinstance(r, dict) and r.get("ok") is False:
                    raise ValueError(r.get("error") or "refusé")
                done.append(label)
            except Exception as e:      # noqa: BLE001
                failed.append(f"{label} : {e}")
        return {"ok": bool(done) or not failed, "name": scene["name"], "done": done, "failed": failed,
                "message": f"Scène « {scene['name']} » lancée : " + (", ".join(d[0].lower() + d[1:] for d in done) or "rien à faire") + "."
                           + (" Pas fait : " + " ; ".join(failed) + "." if failed else ""),
                **({} if done or not failed else {"error": " ; ".join(failed)})}


class PowerTimer:
    """Éteindre, mettre en veille ou redémarrer plus tard. Un seul à la fois, annulable jusqu'au dernier moment, annoncé une minute avant.
    À l'heure dite, Windows s'arrête normalement : un document pas enregistré le retient, rien n'est perdu."""

    def __init__(self, fire, say, clock=time.time):
        self.fire, self.say, self.clock = fire, say, clock
        self.cur: dict = {}
        self._lock = threading.Lock()

    def set(self, what: str, minutes: float, who: str = "") -> dict:
        if what not in WHAT:
            raise ValueError("Choisis éteindre, veille ou redémarrer.")
        secs = max(10.0, min(12 * 3600.0, float(minutes) * 60))
        with self._lock:
            self.cur = {"what": what, "at": self.clock() + secs, "who": who, "warned": secs <= 60}
        if secs <= 60:
            self._warn()
        return self.state()

    def cancel(self) -> bool:
        with self._lock:
            had, self.cur = bool(self.cur), {}
        return had

    def state(self) -> dict | None:
        c = dict(self.cur)
        return {"what": c["what"], "at": c["at"], "left": max(0, round(c["at"] - self.clock())), "who": c["who"]} if c else None

    def _warn(self):
        c = self.cur
        self.say(f"Ce PC {WHAT[c['what']]} dans une minute" + (f" (demandé par {c['who']})" if c["who"] else "") + ".", dict(c))

    def tick(self):
        c = self.cur
        if not c:
            return
        left = c["at"] - self.clock()
        if left <= 60 and not c["warned"]:
            c["warned"] = True
            self._warn()
        if left <= 0:
            with self._lock:
                if self.cur is not c:
                    return
                self.cur = {}
            if left > -120:      # le PC dormait quand l'heure est passée : on ne l'éteint pas au réveil
                self.fire(c["what"])
