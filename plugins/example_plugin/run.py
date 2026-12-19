from datetime import datetime


def run(name: str = "utilisateur") -> str:
    return f"Bonjour {name} ! Il est actuellement {datetime.now().strftime('%H:%M:%S le %d/%m/%Y')}."
