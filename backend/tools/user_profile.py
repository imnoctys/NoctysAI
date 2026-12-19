"""
Profil de l'utilisateur : comment l'IA s'adresse à lui (prénom, surnom, tu/vous, accords, ton), qui il est
(métier, passions, ce qu'il faut éviter), et sa photo affichée à côté de ses messages.
Gardé sur ce PC (memory/user_profile.json). L'IA le lit à chaque réponse et peut le mettre à jour quand on le lui
demande (« appelle-moi Léo », « vouvoie-moi »).
"""
from __future__ import annotations

import json
import threading
from pathlib import Path

FIELDS = {"name": 60, "nickname": 60, "call_me": 60, "address": 10, "gender": 12, "tone": 20, "language": 30,
          "about": 1200, "interests": 600, "avoid": 800, "city": 60, "birthday": 20, "show_photo": 0, "show_name": 0,
          "photo": 300_000, "color": 12, "emoji": 8, "greeting": 1}
TONES = {"chaleureux": "chaleureux et proche", "pro": "professionnel et précis", "drole": "drôle, plein d'humour",
         "direct": "direct, sans détour, réponses courtes", "doux": "doux et rassurant", "enthousiaste": "enthousiaste et motivant"}


class UserProfile:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()

    def get(self) -> dict:
        try:
            d = json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            d = {}
        d.setdefault("address", "tu")
        d.setdefault("show_photo", True)
        d.setdefault("show_name", False)
        d.setdefault("greeting", True)
        return d

    def update(self, **kw) -> dict:
        with self._lock:
            d = self.get()
            for k, v in kw.items():
                if k not in FIELDS or v is None:
                    continue
                if k in ("show_photo", "show_name", "greeting"):
                    d[k] = bool(v)
                elif k == "photo":
                    v = str(v)
                    if v and not v.startswith("data:image/"):
                        continue
                    d[k] = v[:FIELDS[k]]
                else:
                    d[k] = str(v).strip()[:FIELDS[k]]
            if d.get("address") not in ("tu", "vous"):
                d["address"] = "tu"
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
            return d

    def prompt(self) -> str:
        """Bloc ajouté aux consignes de l'IA (sans la photo)."""
        d = self.get()
        call = d.get("call_me") or d.get("nickname") or d.get("name")
        lines = []
        if d.get("name") or call:
            lines.append(f"- Il/elle s'appelle {d.get('name') or call}" + (f" ; appelle-le/la « {call} »" if call else "") + " (sans le répéter à chaque phrase).")
        lines.append("- " + ("VOUVOIE-le/la, toujours." if d.get("address") == "vous" else "Tutoie-le/la."))
        g = d.get("gender")
        if g in ("masculin", "féminin"):
            lines.append(f"- Accorde au {g} quand tu parles de lui/elle (ex. « {'content' if g == 'masculin' else 'contente'} »).")
        if d.get("tone") in TONES:
            lines.append(f"- Ton préféré : {TONES[d['tone']]}.")
        if d.get("language") and d["language"].lower() not in ("français", "francais", "fr"):
            lines.append(f"- Réponds en {d['language']}.")
        for k, label in (("about", "Qui il/elle est"), ("interests", "Centres d'intérêt"), ("city", "Ville"), ("avoid", "À ÉVITER absolument")):
            if d.get(k):
                lines.append(f"- {label} : {d[k]}")
        if not lines:
            return ""
        return "\n\nL'UTILISATEUR (son profil, à respecter ; s'il te demande de changer comment tu l'appelles ou de le vouvoyer, utilise set_user_profile) :\n" + "\n".join(lines)
