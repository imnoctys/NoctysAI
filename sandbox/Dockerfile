# Environnement de développement de l'agent : tout son code s'exécute ici, jamais directement sur Windows.
# Python 3.12 + un outillage de dev complet, pour qu'il puisse écrire, tester, vérifier et formater
# du code sans rien avoir à installer avant (il peut quand même ajouter d'autres paquets avec install_package).
FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl git ca-certificates build-essential sqlite3 jq unzip \
    && rm -rf /var/lib/apt/lists/*

# Outillage de dev : tests, lint, format, typage
RUN pip install --no-cache-dir pytest pytest-timeout ruff black mypy ipython

# Bibliothèques les plus utilisées (données, web, scraping, images, CLI, async...)
RUN pip install --no-cache-dir \
    requests httpx beautifulsoup4 lxml \
    numpy pandas matplotlib scipy \
    pillow openpyxl python-docx pypdf \
    pyyaml rich typer pydantic \
    aiohttp tqdm python-dateutil

# Bibliothèque de langages (choisie dans l'installateur ou l'onglet Extensions → Langages).
# Chaque paquet s'installe séparément : un langage indisponible n'empêche jamais l'image de se construire.
COPY langages-apt.txt langages-npm.txt langages-sh.txt /tmp/langages/
RUN apt-get update \
    && for p in $(grep -v '^#' /tmp/langages/langages-apt.txt); do \
         DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$p" || echo "!! langage indisponible : $p"; \
       done \
    && rm -rf /var/lib/apt/lists/*
RUN pk=$(grep -v '^#' /tmp/langages/langages-npm.txt | xargs); \
    if [ -n "$pk" ] && command -v npm >/dev/null; then npm install -g --silent $pk || echo "!! npm : $pk"; fi
RUN bash -c 'set +e; grep -v "^#[^ ]" /tmp/langages/langages-sh.txt | bash -x || true'

# Git utilisable directement pour versionner les projets de l'agent
RUN git config --global user.name "Local Agent" \
    && git config --global user.email "agent@localhost" \
    && git config --global init.defaultBranch main \
    && git config --global --add safe.directory '*'

WORKDIR /workspace

# Pas de CMD par défaut : les commandes sont injectées par shell_tools.py au run
