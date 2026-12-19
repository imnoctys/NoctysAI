"""
L'agent gère lui-même ses outils (plugins) : il peut s'en fabriquer de nouveaux, les tester, les
corriger, les supprimer. C'est ce qui le rend « modulable par lui-même » : s'il lui manque une
capacité, il l'écrit, la teste dans la sandbox, et l'utilise.

Garde-fous techniques (pas des limites de contenu) :
- le code est vérifié (syntaxe + fonction d'entrée) AVANT d'être enregistré : un outil cassé
  n'écrase jamais une version qui marchait ;
- chaque mise à jour garde l'ancienne version dans le dossier du plugin (run.py.bak) ;
- tout s'exécute dans la sandbox, jamais dans le serveur.
"""
import json
import shutil

from tools.plugin_loader import PluginLoader


class ToolCreator:
    def __init__(self, plugin_loader: PluginLoader):
        self.plugins = plugin_loader

    @staticmethod
    def _safe_name(name: str) -> str:
        return "".join(c if c.isalnum() or c == "_" else "_" for c in name.strip()).strip("_").lower()

    def _folder(self, name: str):
        return self.plugins.plugins_dir / self._safe_name(name)

    def create_tool(self, name: str, description: str, python_code: str, function_name: str = "run",
                    parameters: str = "") -> str:
        """python_code doit définir `function_name(**kwargs)` qui renvoie du texte ou du JSON.
        `parameters` décrit les arguments attendus (ex: "url: str, max: int = 10")."""
        safe = self._safe_name(name)
        if not safe:
            return "Nom d'outil invalide."
        folder = self._folder(safe)
        if folder.exists():
            return f"L'outil '{safe}' existe déjà : utilise update_tool pour le modifier."
        error = PluginLoader.check_source(python_code, function_name)
        if error:
            return f"Outil non créé — {error}. Corrige le code et réessaie."
        folder.mkdir(parents=True)
        manifest = {
            "name": safe,
            "description": description,
            "entry": "run.py",
            "function": function_name,
            "parameters": parameters,
            "self_created": True,
        }
        (folder / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        (folder / "run.py").write_text(python_code, encoding="utf-8")
        self.plugins.discover()
        return (f"Outil '{safe}' créé. Teste-le maintenant avec test_tool(name=\"{safe}\", arguments={{...}}) "
                f"avant de t'en servir.")

    def update_tool(self, name: str, python_code: str | None = None, description: str | None = None,
                    parameters: str | None = None) -> str:
        folder = self._folder(name)
        manifest_path = folder / "manifest.json"
        if not manifest_path.exists():
            return f"Outil introuvable : {name}"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        entry = folder / manifest.get("entry", "run.py")
        if python_code is not None:
            error = PluginLoader.check_source(python_code, manifest.get("function", "run"))
            if error:
                return f"Mise à jour refusée — {error}. L'ancienne version reste en place."
            if entry.exists():
                shutil.copy2(entry, entry.with_suffix(entry.suffix + ".bak"))
            entry.write_text(python_code, encoding="utf-8")
        if description is not None:
            manifest["description"] = description
        if parameters is not None:
            manifest["parameters"] = parameters
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        self.plugins.discover()
        return f"Outil '{manifest['name']}' mis à jour (ancienne version gardée en run.py.bak)."

    def delete_tool(self, name: str) -> str:
        folder = self._folder(name)
        if not folder.exists():
            return f"Outil introuvable : {name}"
        manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8")) if (folder / "manifest.json").exists() else {}
        if not manifest.get("self_created"):
            return (f"'{name}' a été installé (pas créé par toi) : supprime-le seulement si l'utilisateur le "
                    "demande, depuis l'onglet Plugins.")
        shutil.rmtree(folder)
        self.plugins.discover()
        return f"Outil '{name}' supprimé."

    def test_tool(self, name: str, arguments: dict | None = None) -> str:
        """Exécute l'outil une fois dans la sandbox avec des arguments d'essai et renvoie le résultat
        (ou la trace d'erreur complète, pour pouvoir corriger avec update_tool)."""
        result = self.plugins.call(self._safe_name(name), arguments or {})
        ok = not result.startswith(("Le plugin a échoué", "Plugin inconnu"))
        return ("✓ Test réussi. Résultat :\n" if ok else "✗ Test échoué :\n") + result

    def read_tool(self, name: str) -> str:
        folder = self._folder(name)
        if not (folder / "manifest.json").exists():
            return f"Outil introuvable : {name}"
        manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
        code = (folder / manifest.get("entry", "run.py")).read_text(encoding="utf-8", errors="replace")
        return f"manifest :\n{json.dumps(manifest, ensure_ascii=False, indent=2)}\n\ncode :\n{code}"
