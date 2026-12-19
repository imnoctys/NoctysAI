"""Prépare la liste des langages de la sandbox avant de construire son image Docker.

    python outils/langages.py --sync              écrit sandbox/langages-*.txt depuis langages.json
    python outils/langages.py --set c,go,rust     enregistre un choix puis --sync
"""
import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("languages", ROOT / "backend" / "tools" / "languages.py")
languages = importlib.util.module_from_spec(spec)
spec.loader.exec_module(languages)

if __name__ == "__main__":
    args = sys.argv[1:]
    if "--set" in args:
        ids = args[args.index("--set") + 1].split(",") if len(args) > args.index("--set") + 1 else []
        languages.save([i.strip() for i in ids if i.strip()], ROOT)
    plan = languages.sync(ROOT)
    print("Langages :", ", ".join(languages.selected(ROOT)))
    print(f"Paquets : {len(plan['apt'])} apt, {len(plan['npm'])} npm, {plan['sh']} script(s)")
