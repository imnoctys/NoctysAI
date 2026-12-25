# Bureau virtuel isolé que l'agent contrôle entièrement (souris/clavier simulés via xdotool),
# accessible et pilotable par l'utilisateur en direct depuis son navigateur via noVNC.
# Jamais le vrai bureau Windows de l'utilisateur : toujours ce conteneur, où l'IA a TOUS les droits
# (root, apt, pip, npm, internet). Il est persistant : programmes installés et fichiers sont conservés.
#
# Contient : Visual Studio Code (+ extension Python), Python 3, Git, Chromium (pilotable par l'IA
# pour naviguer et remplir des formulaires pendant que tu regardes), Firefox, un terminal.
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    xvfb x11vnc fluxbox xdotool scrot \
    novnc websockify socat \
    firefox-esr chromium \
    xterm pcmanfm \
    fonts-dejavu fonts-noto-color-emoji \
    python3 python3-pip python3-venv python3-tk \
    git curl wget gpg ca-certificates nano procps \
    sudo wmctrl xclip x11-utils build-essential nodejs npm ffmpeg \
    zip unzip p7zip-full jq tree htop less vim-tiny iputils-ping dnsutils net-tools openssh-client \
    imagemagick sqlite3 \
    && rm -rf /var/lib/apt/lists/*

# pip installe directement dans le système de la VM (c'est sa machine : pas besoin de venv)
RUN printf '[global]\nbreak-system-packages = true\n' > /etc/pip.conf

# Visual Studio Code (dépôt officiel de Microsoft)
RUN wget -qO- https://packages.microsoft.com/keys/microsoft.asc | gpg --dearmor > /usr/share/keyrings/microsoft.gpg \
    && echo "deb [arch=amd64,arm64 signed-by=/usr/share/keyrings/microsoft.gpg] https://packages.microsoft.com/repos/code stable main" \
       > /etc/apt/sources.list.d/vscode.list \
    && apt-get update && apt-get install -y code \
    && rm -rf /var/lib/apt/lists/*

COPY vscode-settings.json /root/.vscode-data/User/settings.json
COPY vscode-argv.json /root/.vscode/argv.json
# Extension Python (coloration, exécution, débogage). Si le téléchargement échoue, VS Code marche quand même.
# Sous Docker + WSL, « code » demande d'abord si on veut vraiment continuer, et n'installe rien sans réponse.
ENV DONT_PROMPT_WSL_INSTALL=1
RUN code --no-sandbox --user-data-dir /root/.vscode-data --install-extension ms-python.python || true

COPY fluxbox-menu /root/.fluxbox/menu
RUN ln -s /usr/share/novnc/vnc.html /usr/share/novnc/index.html \
    && mkdir -p /root/vm_shared \
    && printf '#!/bin/bash\nexec code --no-sandbox --disable-gpu --user-data-dir /root/.vscode-data "${@:-/root/vm_shared}"\n' > /usr/local/bin/vscode \
    && chmod +x /usr/local/bin/vscode

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

# 6080 : interface web noVNC (c'est celle que l'utilisateur ouvre dans son navigateur)
# 5900 : VNC brut (optionnel, pour un client VNC classique type TightVNC/RealVNC)
# 9223 : pilotage de Chromium par l'IA (relayé vers le port de débogage local de Chromium)
EXPOSE 6080 5900 9223

ENTRYPOINT ["/entrypoint.sh"]
