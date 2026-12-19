"""
Assistants : les domaines que l'IA gère pour toi (e-mail, code, recherche, VM, musique…), chacun avec
SON modèle, ses consignes et ses actions rapides. Quand un message touche un domaine activé, l'IA prend
le modèle choisi pour ce domaine (sinon le choix automatique habituel) et suit ses consignes.
Gardé dans memory/assistants.json.
"""
from __future__ import annotations

import json
import re
import time
from pathlib import Path

DOMAINS = [
    {"id": "mail", "name": "E-mail", "icon": "✉", "desc": "Lit, trie, résume et répond à tes e-mails ; brouillons, rangement, corbeille.",
     "re": r"\b(e-?mails?|mails?|courriels?|bo[iî]te de r[ée]ception|inbox|newsletter|r[ée]ponds? [àa] .{0,30}mail)\b",
     "actions": [["Résumer ma boîte", "Fais-moi un résumé de ma boîte mail : ce qui est urgent, ce qui attend une réponse, ce qui peut être ignoré."],
                 ["Trier les non lus", "Trie mes e-mails non lus : propose pour chacun une action (répondre, archiver, corbeille) et applique celles qui sont évidentes."],
                 ["Brouillons de réponse", "Prépare des brouillons de réponse pour les e-mails qui attendent une réponse de ma part."]]},
    {"id": "code", "name": "Code et projets", "icon": "</>", "desc": "Écrit, teste et corrige du code, lit des dépôts GitHub, crée des outils.",
     "re": r"\b(code|python|javascript|typescript|script|bug|erreur|stack ?trace|fonction|classe|programme|compile|github|repo|d[ée]p[oô]t|api|sql|regex)\b",
     "actions": [["Revue de code", "Relis le dernier fichier que j'ai modifié dans le workspace et propose des améliorations concrètes."],
                 ["Nouveau projet", "Crée un nouveau projet Python bien structuré dans le workspace (je te dis lequel juste après)."]]},
    {"id": "web", "name": "Recherche et veille", "icon": "⌕", "desc": "Cherche sur le web, recoupe les sources, compare des produits, suit l'actualité.",
     "re": r"\b(cherche|recherche|trouve|actualit[ée]s?|news|veille|compare|comparatif|meilleur|prix|avis|sources?)\b",
     "actions": [["Veille du jour", "Fais-moi une veille des actualités tech et IA les plus importantes d'aujourd'hui, avec les sources."],
                 ["Comparatif", "Prépare un comparatif sourcé des 3 meilleurs choix pour ce que je cherche (je te dis quoi)."]]},
    {"id": "vm", "name": "Bureau et navigateur", "icon": "▢", "desc": "Travaille dans sa machine virtuelle : sites, comptes, logiciels, captures.",
     "re": r"\b(vm|machine virtuelle|bureau virtuel|navigateur|site|connecte[- ]toi|inscri|cr[ée]e? un compte|formulaire)\b",
     "actions": [["Ouvrir son bureau", "Démarre ta machine virtuelle et ouvre le navigateur sur une page d'accueil, puis dis-moi ce que tu vois."],
                 ["Ranger le bureau", "Fais le ménage dans ta VM : ferme les fenêtres inutiles et libère de la place."]]},
    {"id": "music", "name": "Musique", "icon": "♫", "desc": "Pilote Spotify : lecture, recherche, playlists selon ton humeur.",
     "re": r"\b(spotify|musique|chanson|morceau|playlist|album|artiste|joue|mets (du|de la|un))\b",
     "actions": [["Ambiance travail", "Mets une playlist calme pour travailler sur Spotify."],
                 ["Découverte", "Propose-moi 10 morceaux que je ne connais sûrement pas, dans le style de ce que j'écoute, et lance le premier."]]},
    {"id": "files", "name": "Fichiers et documents", "icon": "▤", "desc": "Lit, résume et range tes documents (PDF, Word, Excel), crée des rapports.",
     "re": r"\b(fichiers?|documents?|pdf|docx?|excel|xlsx|csv|dossiers?|rapport|t[ée]l[ée]charg)\b",
     "actions": [["Ranger le workspace", "Regarde le workspace et propose un rangement clair (dossiers, noms) ; applique-le si c'est sûr."],
                 ["Résumer un document", "Résume le dernier document que j'ai ajouté, en 10 points clés."]]},
    {"id": "write", "name": "Écriture", "icon": "✎", "desc": "Rédige, reformule, traduit et corrige : lettres, posts, histoires.",
     "re": r"\b([ée]cris|r[ée]dige|reformule|corrige|traduis|lettre|po[èe]me|histoire|discours|post|texte|r[ée]sum[ée])\b",
     "actions": [["Corriger un texte", "Je vais te coller un texte : corrige l'orthographe et le style sans changer le sens."],
                 ["Lettre formelle", "Aide-moi à écrire une lettre formelle (je te donne le contexte)."]]},
    {"id": "data", "name": "Calcul et données", "icon": "∑", "desc": "Calculs exacts, tableaux, statistiques, graphiques.",
     "re": r"\b(calcule|combien|statistiques?|moyenne|pourcentage|graphique|tableau|donn[ée]es|budget|conversion|convertis)\b",
     "actions": [["Budget du mois", "Aide-moi à faire mon budget du mois : pose-moi les questions nécessaires puis fais le tableau."]]},
    {"id": "vision", "name": "Images et écran", "icon": "◉", "desc": "Décrit des images, lit des captures, regarde l'écran de sa VM.",
     "re": r"\b(image|photo|capture|screenshot|[ée]cran|regarde|vois|dessin)\b", "actions": []},
    {"id": "routines", "name": "Tâches et routines", "icon": "↻", "desc": "Programme des tâches récurrentes et des rappels, tourne en fond.",
     "re": r"\b(tous les (jours|matins|soirs)|chaque (jour|matin|semaine|heure)|rappelle|programme|routine|toutes les \d+)\b",
     "actions": [["Veille chaque matin", "Programme une veille tech chaque matin à 8 h, résumée dans workspace/veille.md."]]},
]
_BY_ID = {d["id"]: d for d in DOMAINS}


ICONS = ["★", "✉", "</>", "⌕", "▢", "♫", "▤", "✎", "∑", "◉", "↻", "♥", "⚑", "☕", "✈", "⚙", "☀", "⌂", "$", "♞"]


def _kw_regex(words: list[str]) -> str:
    ws = [re.escape(w.strip().lower()) for w in words if w and w.strip()]
    return r"\b(" + "|".join(ws) + r")\b" if ws else ""


class Assistants:
    """Domaines intégrés + assistants créés par l'utilisateur. Pour chacun : activé, modèle, consignes,
    mots qui le déclenchent en plus, actions en un clic ajoutées. Choix du domaine :
    1. « @nom » au début du message (ex. « @mail range ma boîte ») force l'assistant ;
    2. sinon le domaine dont le plus de mots-clés apparaissent (les mots ajoutés par l'utilisateur comptent double)."""
    def __init__(self, path: Path):
        self.path = Path(path)

    def _load(self) -> dict:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _save(self, d: dict):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")

    def _all(self, saved: dict | None = None) -> list[dict]:
        saved = self._load() if saved is None else saved
        return DOMAINS + [dict(c, custom=True) for c in saved.get("_custom", [])]

    def list(self) -> list[dict]:
        saved = self._load()
        out = []
        for d in self._all(saved):
            s = saved.get(d["id"], {})
            out.append({"id": d["id"], "name": d["name"], "icon": d.get("icon", "★"), "desc": d.get("desc", ""),
                        "actions": d.get("actions", []) + s.get("actions_extra", []), "builtin_actions": len(d.get("actions", [])),
                        "custom": bool(d.get("custom")), "keywords": s.get("keywords", []),
                        "enabled": s.get("enabled", True), "model": s.get("model", ""), "instructions": s.get("instructions", ""),
                        "uses": s.get("uses", 0), "last": s.get("last", 0)})
        return out

    def update(self, aid: str, **kw) -> dict:
        saved = self._load()
        dom = next((d for d in self._all(saved) if d["id"] == aid), None)
        if not dom:
            return {"ok": False, "result": "Assistant inconnu."}
        s = saved.setdefault(aid, {})
        for k in ("enabled", "model", "instructions"):
            if k in kw and kw[k] is not None:
                s[k] = bool(kw[k]) if k == "enabled" else str(kw[k])[:3000 if k == "instructions" else 200]
        if kw.get("keywords") is not None:
            ks = kw["keywords"] if isinstance(kw["keywords"], list) else re.split(r"[,;\n]", str(kw["keywords"]))
            s["keywords"] = [k.strip()[:40] for k in ks if k.strip()][:40]
        if kw.get("actions_extra") is not None:
            s["actions_extra"] = [[str(a[0])[:40], str(a[1])[:1000]] for a in kw["actions_extra"] if isinstance(a, (list, tuple)) and len(a) == 2 and a[0] and a[1]][:12]
        if dom.get("custom"):
            for c in saved.get("_custom", []):
                if c["id"] == aid:
                    for k in ("name", "icon", "desc"):
                        if kw.get(k):
                            c[k] = str(kw[k])[:80 if k != "desc" else 300]
        self._save(saved)
        return {"ok": True, "result": f"Assistant « {dom['name']} » mis à jour."}

    def create(self, name: str, icon: str = "★", desc: str = "", keywords=None, instructions: str = "", model: str = "") -> dict:
        name = str(name or "").strip()[:60]
        if not name:
            return {"ok": False, "result": "Donne un nom à l'assistant."}
        saved = self._load()
        base = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_") or "assistant"
        aid, n = "c_" + base, 2
        while any(d["id"] == aid for d in self._all(saved)):
            aid, n = f"c_{base}_{n}", n + 1
        saved.setdefault("_custom", []).append({"id": aid, "name": name, "icon": (icon or "★")[:3], "desc": str(desc or "")[:300], "re": "", "actions": []})
        self._save(saved)
        self.update(aid, keywords=keywords or [], instructions=instructions, model=model, enabled=True)
        return {"ok": True, "id": aid, "result": f"Assistant « {name} » créé."}

    def delete(self, aid: str) -> dict:
        saved = self._load()
        before = len(saved.get("_custom", []))
        saved["_custom"] = [c for c in saved.get("_custom", []) if c["id"] != aid]
        if len(saved["_custom"]) == before:
            return {"ok": False, "result": "Seuls les assistants que tu as créés peuvent être supprimés (les autres se désactivent)."}
        saved.pop(aid, None)
        self._save(saved)
        return {"ok": True, "result": "Assistant supprimé."}

    def route(self, text: str) -> dict | None:
        """Quel assistant prendrait ce message, et pourquoi (sans rien enregistrer)."""
        text = text or ""
        saved = self._load()
        doms = [d for d in self._all(saved) if saved.get(d["id"], {}).get("enabled", True)]
        m = re.match(r"\s*@([\w\-éèêàâîôûç]+)", text, re.I)
        if m:
            key = m.group(1).lower()
            for d in doms:
                if key in (d["id"].lower(), d["id"].lower().removeprefix("c_"), d["name"].lower().replace(" ", ""), d["name"].lower().split()[0]):
                    return {"dom": d, "why": f"tu as écrit @{m.group(1)}", "score": 99}
        best, score, hits = None, 0, []
        for d in doms:
            found = re.findall(d["re"], text, re.I) if d.get("re") else []
            extra_re = _kw_regex(saved.get(d["id"], {}).get("keywords", []))
            extra = re.findall(extra_re, text, re.I) if extra_re else []
            sc = len(found) + 2 * len(extra)
            if sc > score:
                flat = [f if isinstance(f, str) else next((x for x in f if x), "") for f in found + extra]
                best, score, hits = d, sc, [h for h in flat if h][:4]
        if not best:
            return None
        return {"dom": best, "why": "mots repérés : " + ", ".join(f"« {h} »" for h in hits), "score": score}

    def test(self, text: str) -> dict:
        r = self.route(text)
        if not r:
            return {"id": "", "name": "", "why": "Aucun assistant : l'IA répond avec son réglage habituel."}
        s = self._load().get(r["dom"]["id"], {})
        return {"id": r["dom"]["id"], "name": r["dom"]["name"], "icon": r["dom"].get("icon", "★"), "why": r["why"], "model": s.get("model", "")}

    def match(self, text: str) -> dict | None:
        """L'assistant qui prend ce message (son usage est compté)."""
        r = self.route(text)
        if not r:
            return None
        best = r["dom"]
        saved = self._load()
        s = saved.get(best["id"], {})
        s["uses"] = s.get("uses", 0) + 1
        s["last"] = time.time()
        saved[best["id"]] = s
        try:
            self._save(saved)
        except OSError:
            pass
        return {"id": best["id"], "name": best["name"], "model": s.get("model", ""), "instructions": s.get("instructions", ""), "why": r["why"]}
