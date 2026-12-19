"""
Skills : des méthodes de travail réutilisables, au même format que les skills de Claude.
Un skill = un dossier skills/<nom>/ contenant SKILL.md :

    ---
    name: projet-python
    description: Quand l'utilisateur demande un programme Python complet (plusieurs fichiers, tests).
    enabled: true
    ---
    (les instructions en markdown)

L'IA voit en permanence la liste des skills actifs (nom + description, c'est court) et charge les
instructions complètes avec use_skill quand la description correspond à la demande. Toi (onglet
Extensions) et l'IA (create_skill / update_skill) pouvez en créer et les modifier.
"""
import re
import shutil
import unicodedata
from pathlib import Path

_STOP = set("""le la les un une des de du d l et ou a au aux en dans sur pour par avec sans que qui quoi est sont ce cet cette ces
mon ma mes ton ta tes son sa ses notre votre leur leurs je tu il elle on nous vous ils elles me te se y ne pas plus moins tres
fais fait faire moi toi peux peut veux veut comment quand quel quelle quels quelles the and for with you your how what
quand l utilisateur demande skill""".split())


def _words(text: str) -> set:
    t = unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    return {w[:6] for w in re.findall(r"[a-z0-9+#]{3,}", t) if w not in _STOP}

FRONT_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", re.S)


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9-]+", "-", name.strip().lower()).strip("-")[:64]


def parse_skill(text: str) -> tuple[dict, str]:
    m = FRONT_RE.match(text.replace("\r\n", "\n"))
    if not m:
        return {}, text
    meta = {}
    for line in m.group(1).splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    return meta, m.group(2).strip()


def render_skill(name: str, description: str, body: str, enabled: bool) -> str:
    description = " ".join(description.split())
    return f"---\nname: {name}\ndescription: {description}\nenabled: {'true' if enabled else 'false'}\n---\n\n{body.strip()}\n"


class SkillStore:
    def __init__(self, skills_dir: str):
        self.dir = Path(skills_dir)
        self.dir.mkdir(parents=True, exist_ok=True)

    def _path(self, name: str) -> Path:
        return self.dir / _slug(name) / "SKILL.md"

    def list(self) -> list[dict]:
        out = []
        for f in sorted(self.dir.glob("*/SKILL.md")):
            meta, body = parse_skill(f.read_text(encoding="utf-8", errors="replace"))
            out.append({
                "name": meta.get("name") or f.parent.name,
                "folder": f.parent.name,
                "description": meta.get("description", ""),
                "enabled": meta.get("enabled", "true").lower() != "false",
                "size": len(body),
            })
        return out

    def get(self, name: str) -> dict | None:
        p = self._path(name)
        if not p.exists():
            match = next((s for s in self.list() if s["name"] == name), None)
            if not match:
                return None
            p = self.dir / match["folder"] / "SKILL.md"
        meta, body = parse_skill(p.read_text(encoding="utf-8", errors="replace"))
        return {"name": meta.get("name") or p.parent.name, "description": meta.get("description", ""),
                "enabled": meta.get("enabled", "true").lower() != "false", "body": body}

    def save(self, name: str, description: str, body: str, enabled: bool = True) -> str:
        slug = _slug(name)
        if not slug:
            return "Nom de skill invalide."
        if not description.strip():
            return "La description est obligatoire : c'est elle qui dit à l'IA quand utiliser le skill."
        if not body.strip():
            return "Les instructions du skill sont vides."
        p = self._path(slug)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(render_skill(slug, description, body, enabled), encoding="utf-8")
        return f"Skill « {slug} » enregistré."

    def set_enabled(self, name: str, enabled: bool) -> str:
        s = self.get(name)
        if not s:
            return f"Skill introuvable : {name}"
        return self.save(s["name"], s["description"], s["body"], enabled).replace("enregistré", "activé" if enabled else "désactivé")

    def remove(self, name: str) -> str:
        folder = self.dir / _slug(name)
        if not folder.exists():
            return f"Skill introuvable : {name}"
        shutil.rmtree(folder)
        return f"Skill « {name} » supprimé."

    # ---------- pour l'agent ----------

    def prompt_section(self) -> str:
        """Ajouté au prompt système : liste courte des skills actifs."""
        active = [s for s in self.list() if s["enabled"]]
        if not active:
            return ""
        lines = "\n".join(f"- {s['name']} : {s['description']}" for s in active)
        return ("\n\nSKILLS DISPONIBLES (méthodes de travail) — si la demande correspond à une description, "
                "charge d'abord le skill avec use_skill(name) puis suis ses instructions :\n" + lines)

    def match(self, message: str, min_score: float = 2.0):
        """Le skill actif le plus adapté à un message (mots en commun avec le nom, le titre et la description),
        ou None. Instantané (pas d'appel au modèle) : sert à charger la bonne méthode d'office."""
        words = _words(message)
        if len(words) < 2:
            return None
        best, best_score = None, 0.0
        for sk in self.list():
            if not sk["enabled"]:
                continue
            name_w = _words(sk["name"].replace("-", " "))
            desc_w = _words(sk.get("description", ""))
            score = 2.0 * len(words & name_w) + len(words & desc_w)
            if score > best_score:
                best, best_score = sk, score
        return best if best and best_score >= min_score else None

    def use(self, name: str) -> str:
        s = self.get(name)
        if not s:
            names = ", ".join(x["name"] for x in self.list() if x["enabled"]) or "(aucun)"
            return f"Skill introuvable : {name}. Skills actifs : {names}"
        if not s["enabled"]:
            return f"Le skill « {name} » est désactivé."
        return f"# Skill : {s['name']}\n\n{s['body']}"


STARTER_SKILLS = {
    "projet-python": ("Quand l'utilisateur demande un programme Python complet (plusieurs fichiers, outil, script réutilisable, application).", """
# Projet Python propre

1. Crée un dossier dédié dans le workspace (nom court, en minuscules).
2. Structure minimale :
   - `main.py` : point d'entrée, avec `if __name__ == "__main__":` et des arguments via argparse si utile.
   - modules séparés par responsabilité (ex. `donnees.py`, `calculs.py`), fonctions courtes et nommées clairement.
   - `test_<module>.py` avec pytest : au moins un cas normal ET un cas limite par fonction importante.
   - `README.md` : à quoi ça sert, comment le lancer, exemple.
   - `requirements.txt` seulement si des bibliothèques externes sont nécessaires.
3. Écris d'abord les fonctions cœur, puis les tests, puis `main.py`.
4. Vérifie dans cet ordre : `run_tests`, `lint_python`, puis `run_python_file` sur un exemple réel.
5. Corrige jusqu'à ce que tout passe. Montre à l'utilisateur la commande pour lancer le programme et un exemple de sortie réelle.
"""),
    "debogage": ("Quand un programme plante, renvoie une erreur ou donne un mauvais résultat, et qu'il faut trouver et corriger la cause.", """
# Méthode de débogage

1. Reproduis le problème toi-même (run_python_file / run_tests) et lis la trace d'erreur en entier, en partant du bas.
2. Localise : `search_files` sur le nom de la fonction ou le message, puis `read_lines` autour de la ligne en cause.
3. Formule UNE hypothèse précise sur la cause (pas sur le symptôme).
4. Vérifie-la avant de corriger : petit `run_python` qui isole le cas, ou un print temporaire.
5. Écris un test qui échoue à cause du bug, PUIS corrige avec `edit_file`, puis relance tous les tests.
6. Retire les prints temporaires. Explique en 2-3 phrases la cause réelle et la correction.
"""),
    "veille-web": ("Quand l'utilisateur veut une recherche approfondie sur un sujet, une comparaison ou un état des lieux à jour.", """
# Recherche approfondie

1. Découpe la question en 3 à 6 sous-questions.
2. Pour chacune : `web_search` avec des requêtes courtes et différentes, puis `fetch_page` sur les 2-3 meilleures sources
   (sources officielles et récentes d'abord, forums en dernier).
3. Note chaque fait avec sa source (URL) au fur et à mesure dans un fichier du workspace, pour ne rien perdre.
4. Croise : si deux sources se contredisent, cherche une troisième et signale le désaccord.
5. Rédige un rapport markdown : réponse courte en tête, puis détails par sous-question, puis la liste des sources.
6. Dis clairement ce qui reste incertain.
"""),
    "rapport-markdown": ("Quand l'utilisateur demande un document, un rapport, un compte rendu ou une synthèse à garder.", """
# Rapport en markdown

- Titre clair, puis un résumé de 3 à 5 lignes qui répond directement à la demande.
- Sections avec des titres `##`, phrases courtes, listes seulement pour des éléments vraiment parallèles.
- Tableaux pour comparer plusieurs options selon les mêmes critères.
- Chiffres et faits avec leur source.
- Enregistre le fichier dans le workspace (`rapports/<sujet>.md`) et donne son chemin à l'utilisateur.
"""),
}


def install_starter_skills(store: SkillStore):
    """Installe les skills de départ s'ils n'existent pas (jamais d'écrasement d'un skill modifié)."""
    for name, (description, body) in STARTER_SKILLS.items():
        if not store._path(name).exists():
            store.save(name, description, body)
