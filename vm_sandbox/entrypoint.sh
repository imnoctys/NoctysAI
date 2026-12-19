#!/bin/bash
set -e

export DISPLAY=:1

# Au redémarrage d'une VM persistante, d'anciens verrous empêcheraient l'écran de démarrer
rm -f /tmp/.X1-lock /tmp/.X11-unix/X1
mkdir -p /root/vm_shared

# Écran virtuel (1600x900 par défaut, réglable dans config.yaml : vm.resolution), 24 bits
Xvfb :1 -screen 0 "${VM_RES:-1920x1080}x24" -dpi 96 +extension RANDR &
sleep 1

# Gestionnaire de fenêtres minimal (clic droit sur le bureau = menu : VS Code, terminal, navigateurs)
fluxbox &
sleep 1

# Serveur VNC sur le display virtuel. Sans mot de passe : les ports ne sont publiés que sur
# 127.0.0.1 (seul ton PC peut s'y connecter, voir vm_control.py).
x11vnc -display :1 -nopw -forever -shared -rfbport 5900 -bg -o /var/log/x11vnc.log \
  -wait 4 -defer 4 -threads -noxdamage   # ~60 images/s en local : réactif comme une vraie machine

# Pont web (noVNC) : permet d'ouvrir et contrôler ce bureau depuis un simple navigateur
websockify --web /usr/share/novnc 6080 localhost:5900 &

# Relais du port de débogage de Chromium (qui n'écoute que sur 127.0.0.1 dans la VM) vers
# l'extérieur du conteneur : c'est par là que l'IA pilote le navigateur que tu vois à l'écran.
socat TCP-LISTEN:9223,fork,reuseaddr,bind=0.0.0.0 TCP:127.0.0.1:9222 &

# Un terminal et le dossier partagé ouverts par défaut
sleep 1
xterm -fa Monospace -fs 11 -bg '#15161b' -fg '#ebe8e2' -geometry 90x24+10+10 -e bash -c 'cd /root/vm_shared; exec bash' &
pcmanfm /root/vm_shared &

wait
