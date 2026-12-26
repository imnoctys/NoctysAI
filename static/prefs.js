// ===================================================================================
// Préférences d'interface (gardées sur ce PC) : envoi au clavier, heure des messages, sons doux,
// halo qui suit la souris, apparition des messages, lecture vocale, thème selon l'heure, mode zen,
// bouton « tout en bas », et la fenêtre « Nouveautés » à chaque nouvelle version.
// ===================================================================================
(function () {
  const KEY = "uiPrefs";
  const DEFAULTS = { sendKey: "enter", showTimes: true, sounds: false, volume: 0.5, cursorGlow: false, msgAnim: "glisse",
    autoSpeak: false, voice: "", voiceRate: 1, autoTheme: false, dayTheme: "light", nightTheme: "", zen: false, density: "normal",
    textScale: 1, chatWidth: 820, corners: "doux", userSide: "droite", uiFont: "" };
  let P = Object.assign({}, DEFAULTS);
  try { Object.assign(P, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (_) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (_) {} };
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const root = document.documentElement;

  function apply() {
    root.classList.toggle("hide-times", !P.showTimes);
    root.dataset.msgAnim = P.msgAnim;
    root.dataset.density = P.density;
    root.classList.toggle("zen", !!P.zen);
    // Personnalisation de la lecture : taille du texte, largeur du fil, coins, côté de tes messages, police
    root.style.setProperty("--chat-scale", P.textScale);
    root.classList.toggle("chatw-pref", P.chatWidth !== 820);
    root.style.setProperty("--chat-w-pref", P.chatWidth >= 1600 ? "100%" : P.chatWidth + "px");
    root.dataset.corners = P.corners;
    root.dataset.userSide = P.userSide;
    if (P.uiFont) root.style.setProperty("--font-ui-pref", P.uiFont); else root.style.removeProperty("--font-ui-pref");
    root.classList.toggle("ui-font-pref", !!P.uiFont);
    glow(P.cursorGlow);
    P.autoTheme = false;   // retiré avec le mode clair
  }
  function setPref(k, v) { P[k] = v; save(); apply(); }
  window.UiPrefs = { all: () => P, set: setPref };
  // Fenêtre fermée : on prévient le serveur (il attend 20 s au cas où ce n'est qu'un rechargement, puis arrête tout)
  window.addEventListener("pagehide", () => { try { navigator.sendBeacon("/app/closing", new Blob(["{}"], { type: "application/json" })); } catch (_) {} });

  // ---------- Envoi : Entrée ou Ctrl+Entrée ----------
  const input = document.getElementById("input");
  if (input) input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || P.sendKey !== "ctrl") return;
    if (!(e.ctrlKey || e.metaKey) && !e.shiftKey) e.stopImmediatePropagation();   // Entrée seule = nouvelle ligne
    else if (e.ctrlKey || e.metaKey) { e.preventDefault(); e.stopImmediatePropagation(); if (typeof send === "function") send(); }
  }, { capture: true });

  // ---------- Sons doux (synthétisés, aucun fichier) ----------
  let actx = null;
  function tone(notes) {
    if (!P.sounds) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = actx.currentTime + 0.01;
      notes.forEach(([f, at, dur]) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0, t0 + at);
        g.gain.linearRampToValueAtTime(0.08 * P.volume, t0 + at + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
        o.connect(g).connect(actx.destination);
        o.start(t0 + at); o.stop(t0 + at + dur + 0.05);
      });
    } catch (_) {}
  }
  const SOUND = { send: [[660, 0, 0.12], [880, 0.06, 0.14]], done: [[784, 0, 0.18], [1046, 0.1, 0.3]], error: [[330, 0, 0.25], [262, 0.12, 0.3]] };
  window.UiSound = (k) => tone(SOUND[k] || SOUND.done);
  const chatEl = document.getElementById("chat");
  if (chatEl) new MutationObserver((ms) => ms.forEach(m => m.addedNodes.forEach(n => {
    if (n.nodeType === 1 && n.matches(".bubble.user") && !n.classList.contains("from-history")) setTimeout(() => !n.classList.contains("from-history") && tone(SOUND.send), 0);
  }))).observe(chatEl, { childList: true });
  window.addEventListener("agent-idle", () => tone(SOUND.done));

  // ---------- Halo qui suit la souris ----------
  let glowEl = null, gx = 0, gy = 0, raf = 0;
  function glow(on) {
    if (on && !glowEl) {
      glowEl = el("div", "cursor-glow"); glowEl.setAttribute("aria-hidden", "true");
      document.body.appendChild(glowEl);
      window.addEventListener("pointermove", onMove, { passive: true });
    } else if (!on && glowEl) {
      glowEl.remove(); glowEl = null; window.removeEventListener("pointermove", onMove);
    }
  }
  function onMove(e) {
    gx = e.clientX; gy = e.clientY;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (glowEl) glowEl.style.transform = `translate(${gx - 300}px, ${gy - 300}px)`; });
  }

  // ---------- Thème selon l'heure ----------
  function autoTheme() {
    if (typeof applyTheme !== "function") return;
    const h = new Date().getHours();
    const want = (h >= 7 && h < 20) ? P.dayTheme : P.nightTheme;
    if (!want) return;
    let cur = ""; try { cur = localStorage.getItem("theme") || ""; } catch (_) {}
    if (cur !== want) applyTheme(want);
  }


  // ---------- Mode zen ----------
  function toggleZen() { setPref("zen", !P.zen); if (typeof toast === "function") toast(P.zen ? "Mode zen : Ctrl+Maj+Z pour revenir." : "Mode zen désactivé.", "info"); }
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "Z" || e.key === "z")) { e.preventDefault(); toggleZen(); }
  });

  // ---------- Bouton « tout en bas » ----------
  if (chatEl) {
    const down = el("button", "jump-down");
    down.type = "button"; down.title = "Aller tout en bas"; down.setAttribute("aria-label", "Aller tout en bas");
    down.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>';
    chatEl.parentElement.appendChild(down);
    const check = () => down.classList.toggle("show", chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight > 160);
    chatEl.addEventListener("scroll", check, { passive: true });
    new MutationObserver(check).observe(chatEl, { childList: true, subtree: false });
    down.addEventListener("click", () => toBottom(true));
  }

  // ---------- Section « Interface » dans les Réglages ----------
  function buildSettings() {
    const panel = document.querySelector("#panel-settings .panel-inner");
    if (!panel || panel.querySelector(".ui-prefs")) return;
    const h = el("h2", "ui-prefs", "Interface");
    const sub = el("p", "hint ui-prefs-sub", "Gardé sur ce PC, appliqué tout de suite.");
    const grid = el("div", "settings-grid");
    const row = (label, small, control) => {
      const l = el("label", "", label);
      if (small) l.appendChild(el("small", "", small));
      grid.append(l, control);
    };
    const sw = (k) => {
      const l = el("label", "switch"); const i = el("input"); i.type = "checkbox"; i.checked = !!P[k];
      i.addEventListener("change", () => setPref(k, i.checked)); l.append(i, el("span")); return l;
    };
    const sel = (k, options) => {
      const s = el("select");
      options.forEach(([v, t]) => { const o = el("option", "", t); o.value = v; s.appendChild(o); });
      s.value = P[k]; s.addEventListener("change", () => setPref(k, s.value)); return s;
    };
    const range = (k, min, max, step, fmt) => {
      const w = el("div", "ui-range"); const i = el("input"); i.type = "range"; i.min = min; i.max = max; i.step = step; i.value = P[k];
      const v = el("span", "", fmt(P[k]));
      i.addEventListener("input", () => { v.textContent = fmt(+i.value); setPref(k, +i.value); }); w.append(i, v); return w;
    };
    row("Envoyer un message", "Shift+Entrée fait toujours un retour à la ligne", sel("sendKey", [["enter", "Entrée"], ["ctrl", "Ctrl+Entrée (Entrée = nouvelle ligne)"]]));
    row("Heure des messages", "sous chaque message", sw("showTimes"));
    row("Apparition des messages", null, sel("msgAnim", [["glisse", "Glissement"], ["fondu", "Fondu"], ["zoom", "Zoom léger"], ["aucune", "Aucune"]]));
    row("Densité", "espace entre les messages", sel("density", [["compact", "Compacte"], ["normal", "Normale"], ["aere", "Aérée"]]));
    row("Taille du texte", "messages de la conversation", range("textScale", 0.85, 1.3, 0.05, (x) => Math.round(x * 100) + " %"));
    row("Largeur de la conversation", null, range("chatWidth", 640, 1600, 40, (x) => x >= 1600 ? "toute la largeur" : x + " px"));
    row("Coins", "arrondi des bulles, cartes et boutons", sel("corners", [["doux", "Doux"], ["ronds", "Très ronds"], ["nets", "Nets"]]));
    row("Tes messages", null, sel("userSide", [["droite", "À droite (style messagerie)"], ["gauche", "À gauche, comme l'IA"]]));
    row("Police", "pour toute l'interface", sel("uiFont", [["", "Celle du thème"], ["'Segoe UI', system-ui, sans-serif", "Segoe UI (Windows)"], ["Inter, system-ui, sans-serif", "Inter"],
      ["Georgia, 'Times New Roman', serif", "Georgia (avec empattements)"], ["'Cascadia Code', Consolas, monospace", "Cascadia Code (chasse fixe)"], ["'Atkinson Hyperlegible', Verdana, sans-serif", "Très lisible (Verdana)"]]));
    row("Sons doux", "un petit son à l'envoi et quand la réponse est prête", sw("sounds"));
    row("Volume des sons", null, range("volume", 0.1, 1, 0.1, (x) => Math.round(x * 100) + " %"));
    row("Halo qui suit la souris", "une lueur douce sous le curseur", sw("cursorGlow"));
    row("Lire les réponses à voix haute", "automatiquement, dès qu'elles sont prêtes (voix de Windows, hors ligne)", sw("autoSpeak"));
    const voiceSel = el("select");
    const fillVoices = () => {
      const vs = window.Speech ? window.Speech.voices() : [];
      voiceSel.innerHTML = "";
      const o0 = el("option", "", vs.length ? "Automatique (meilleure voix française)" : "Aucune voix française trouvée"); o0.value = ""; voiceSel.appendChild(o0);
      vs.forEach(v => { const o = el("option", "", `${v.name} (${v.lang})`); o.value = v.name; voiceSel.appendChild(o); });
      voiceSel.value = P.voice || "";
    };
    fillVoices();
    if (window.speechSynthesis) window.speechSynthesis.addEventListener?.("voiceschanged", fillVoices);
    voiceSel.addEventListener("change", () => { setPref("voice", voiceSel.value); try { const vp = JSON.parse(localStorage.getItem("voiceProfile") || "{}"); vp.voice = voiceSel.value; localStorage.setItem("voiceProfile", JSON.stringify(vp)); } catch (_) {} });
    const voiceWrap = el("div", "ui-voice");
    const test = el("button", "btn-secondary btn-sm", "Écouter"); test.type = "button";
    test.addEventListener("click", () => window.Speech && window.Speech.speak("Bonjour, je suis NoctysAI. Voici ma voix.", null));
    voiceWrap.append(voiceSel, test);
    row("Voix", null, voiceWrap);
    const studio = el("button", "btn-sm", "Ouvrir le studio voix"); studio.type = "button";
    studio.addEventListener("click", () => window.VoiceStudio && window.VoiceStudio.open());
    row("Studio voix", "hauteur, volume, pauses, prononciations, préréglages, « fais dire ceci à l'IA »", studio);
    const av = el("button", "btn-sm", "Personnaliser l'avatar 3D"); av.type = "button";
    av.addEventListener("click", () => window.Avatar && window.Avatar.studio());
    row("Avatar 3D", "un personnage qui te regarde et parle avec la voix de l'IA", av);
    row("Vitesse de lecture", null, range("voiceRate", 0.7, 1.8, 0.1, (x) => "×" + x.toFixed(1)));
    row("Mode zen", "cache la barre latérale et l'activité (Ctrl+Maj+Z)", sw("zen"));
    // Réglages du serveur (fermeture) : enregistrés dans NoctysAI, pas seulement dans cette fenêtre
    const srvSw = (key, def) => {
      const l = el("label", "switch"); const i = el("input"); i.type = "checkbox"; i.checked = def;
      fetch("/settings").then(r => r.json()).then(d => { const v = d.values && d.values[key]; if (v != null) i.checked = !!v; }).catch(() => {});
      i.addEventListener("change", async () => {
        const r = await (await fetch("/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [key]: i.checked }) })).json().catch(() => ({}));
        if (r.errors && r.errors.length) toast(r.errors.join(" · "), "error");
      });
      l.append(i, el("span")); return l;
    };
    row("Fermer la fenêtre arrête tout", "programmes, VM, modèle en mémoire… tout de suite, ou après 20 s dans un navigateur (le temps d'un rechargement)", srvSw("app.stop_on_close", true));
    row("… y compris Ollama", null, srvSw("app.close_stop_ollama", true));
    row("… y compris Docker Desktop", "sauf s'il fait tourner autre chose que NoctysAI", srvSw("app.close_stop_docker", true));
    const news = el("button", "btn-secondary btn-sm", "Voir les nouveautés"); news.type = "button";
    news.addEventListener("click", () => showNews(true));
    row("Nouveautés de la version", null, news);
    panel.prepend(h, sub, grid);
  }

  // ---------- Fenêtre « Nouveautés » ----------
  // Un numéro seul ouvre une version ; la fenêtre montre la plus récente, les autres à la demande.
  const NEWS = [
    "2.0",
    ["⚡", "Des réponses plus rapides, et plus justes", "La consigne envoyée au modèle à chaque message est quatre fois plus courte : la réponse commence plus tôt et la conversation a bien plus de place. Le modèle se charge dès que tu ouvres NoctysAI. L'IA lit aussi les appels d'outils au format natif de Qwen."],
    ["✅", "« C'est fait » veut dire que c'est fait", "Il arrivait à l'IA d'annoncer « la musique est en pause » ou de résumer des e-mails sans rien avoir ouvert. Pour les demandes courantes, NoctysAI vérifie maintenant : si aucun outil n'a servi, la réponse est effacée et l'IA agit vraiment, ou dit que c'est impossible."],
    ["⏻", "Fermer NoctysAI ferme vraiment tout", "Ollama et Docker Desktop restaient ouverts après la fermeture de la fenêtre. Ils se ferment maintenant avec elle, sauf si Docker fait tourner autre chose. Ça se choisit dans Réglages."],
    ["👁️", "Regarde mon écran", "Demande « c'est quoi cette erreur ? » : avec ton accord, l'IA regarde ton écran et te répond. Une seule image, analysée sur ton PC. Banques et mots de passe sont noircis."],
    ["🎧", "Le son du PC sur ton téléphone", "Page Commandes ou Écran du téléphone : « Écouter le PC ». Le son est chiffré comme le reste, et marche même si les haut-parleurs du PC sont coupés."],
    ["🎬", "Scènes", "Film, Jeu, Travail, Bonne nuit : plusieurs gestes d'une seule touche, depuis la page Tout, le téléphone, ou en le disant à l'IA. Tu peux les changer et créer les tiennes."],
    ["⏲️", "Minuteur d'arrêt", "Éteindre, mettre en veille ou redémarrer plus tard, avec un compte à rebours et un bouton pour annuler. Un document pas enregistré retient Windows : rien n'est perdu."],
    ["🖱️", "Elle agit mieux sur ton PC", "« Ouvre la calculatrice » trouve l'application dans le menu Démarrer, « mets le son à 30 % » règle le volume exact, et « mets en pause » ne relance plus une musique arrêtée."],
    ["✉️", "Rien ne part sans toi", "Avant d'envoyer un e-mail, ou d'agir sur un service branché (connecteur API, serveur MCP), l'IA t'affiche exactement ce qui va partir. Tu valides, ou pas. Ça se règle dans Réglages, « Demander avant d'agir »."],
    ["🛡️", "Mode invité et téléphone mieux fermés", "En mode invité, l'IA pouvait encore lire tes e-mails, tes anciennes conversations et tes documents. Ce mode ne laisse plus passer que les outils sans rien de personnel."],
    ["🔧", "Réparé", "Fermée puis rouverte aussitôt, NoctysAI s'ouvre et reste ouverte. Tu peux remonter dans la conversation pendant qu'elle écrit. Les boutons de la barre de saisie ne se chevauchent plus quand la fenêtre est étroite."],
    ["🧾", "Un journal en français", "« Fichier écrit : courses.txt » au lieu de « write_file relative_path=courses.txt », dans Aujourd'hui, dans Sûreté et pendant qu'elle travaille."],
    "1.9",
    ["📱", "Ton PC dans ta poche", "Nouvelle page Téléphone. Vois l'écran en direct, touche pour cliquer, tape au clavier, lance une application, change la musique, envoie des fichiers et discute avec ton IA. Rien à installer sur le téléphone : tu vises un QR code."],
    ["🔒", "Chiffré, et jamais en cachette", "Le téléphone et le PC se parlent directement, sans serveur. Banques et mots de passe restent cachés. Un bandeau s'affiche sur le PC tant qu'un téléphone regarde, et « Couper » arrête tout."],
    ["🌍", "Aussi quand tu n'es pas chez toi", "Avec Tailscale (gratuit) sur le PC et le téléphone, tout marche de partout. Trois réglages gardent le PC joignable : rester active fenêtre fermée, s'ouvrir avec Windows, ne pas s'endormir. Telegram accepte aussi /pause, /volume 30 ou /verrouiller."],
    ["🧍", "Le personnage du bureau se laisse enfin attraper", "L'attraper, le caresser ou double-cliquer dessus ne faisait rien : c'est réparé. Il te suit des yeux sur tout l'écran, dort quand tu t'absentes, lit le soir, te montre tes rappels et parle un peu de lui-même."],
    ["👂", "Elle t'entend", "Dis « Hey Nyx » suivi de ta question, ou maintiens Ctrl+Alt+Espace et parle. Tout est transcrit sur ton PC. Elle peut ne répondre qu'à ta voix (page Compagnon, Écoute)."],
    ["🔧", "Des réglages qui règlent", "Une trentaine de réglages de la page Compagnon ne changeaient rien. Ils marchent tous, ou ont disparu. Et Ctrl+Alt+Échap bloque vraiment les actions sur le PC, où que tu sois."],
    ["🔁", "Ce qui devait démarrer tout seul démarre", "La sauvegarde quotidienne, les bots Discord et Telegram et la libération de la carte graphique au repos ne se lançaient jamais d'eux-mêmes. C'est réparé."],
    ["🛡", "Les sites web tenus à l'écart", "Un site ouvert dans ton navigateur ne peut plus envoyer de message à ton IA."],
    ["🪟", "À l'aise dans une petite fenêtre", "Menu repliable, pages qui ne débordent plus, textes plus lisibles. Et une réponse en cours reste dans sa conversation, même si tu en ouvres une autre."],
    "1.8",
    ["🪟", "Une vraie application Windows", "La fenêtre appartient maintenant à NoctysAI.exe, avec sa propre icône près de l'horloge. L'écran d'ouverture laisse la place à l'interface dès qu'elle est prête."],
    ["🧍", "Personnage du bureau refait", "Vraiment transparent, il marche sur la barre des tâches, s'assoit en haut de tes fenêtres, saute, change d'écran et se laisse attraper. Les danses sont supprimées."],
    ["✨", "Un personnage dès le départ", "Un personnage 3D complet est livré avec NoctysAI : gestes, expressions, lèvres et décor. Le tien reste choisi si tu en avais un."],
    ["🗣", "Une voix qui parle 35 langues", "Elle s'installe toute seule et reconnaît la langue de chaque phrase pour prendre une voix native."],
    ["🌐", "Réponse en ligne automatique, sans clé", "Si le moteur de ton PC ne peut pas répondre, un service gratuit prend le relais. NoctysAI te demande ton accord une fois. À régler dans Modèles, Par API."],
    ["🏆", "Défis refaits", "45 défis, un classement par modèle, la réponse de l'IA et la raison de chaque échec. Une panne du moteur ne compte plus comme une erreur."],
    ["🔌", "« All connection attempts failed » réglé", "NoctysAI relance Ollama et attend qu'il soit prêt. Ollama tourne en arrière-plan, sans fenêtre."],
    ["💬", "Menus et messages lisibles", "Fonds opaques partout. Les messages s'affichent en haut, regroupés, et le personnage ne les cache plus."],
    ["🧹", "Fini les installateurs .bat", "Setup-NoctysAI.exe installe, répare et met à jour, même quand NoctysAI est ouverte."],
    "1.7",
    ["🚪", "NoctysAI s'ouvre à nouveau", "La 1.6 s'arrêtait dès le démarrage à cause d'une erreur dans son lanceur. C'est corrigé, et si une panne arrive un jour, l'écran d'ouverture te dit laquelle au lieu de disparaître."],
    ["🐈‍⬛", "Setup fluide", "Le chat est redessiné à la vitesse de ton écran (60, 144 Hz ou plus)."],
    ["⏱", "Temps restant fiable", "Il descend avec l'horloge au lieu de grimper d'une seconde par seconde, et la barre ne se fige plus."],
    ["🎛", "Réglée sur ton PC", "Mémoire du modèle, cœurs, réglages d'Ollama et effets de l'interface se calculent selon ta carte graphique (NVIDIA, AMD ou Intel), ta RAM et ton modèle. À voir dans Modèles, Profil de la machine."],
    ["🛟", "4 Go toujours libres", "NoctysAI laisse 4 Go de mémoire graphique et 4 Go de RAM à tes autres programmes, et libère son modèle si un jeu en a besoin. Réglable dans Modèles, Profil de la machine."],
    ["🐳", "Installation bien plus courte avec Docker", "La sandbox et le bureau virtuel se construisent en arrière-plan, après l'ouverture. VS Code marche aussi dans le bureau virtuel."],
    "1.6",
    ["🎬", "Ta vidéo ou ton image en fond", "Menu ⋯ → Apparence. Ajoute une vidéo, une image ou un GIF : l'interface devient transparente par-dessus. NoctysAI retrouve aussi ceux déjà sur ton PC."],
    ["🪟", "Verre réglable", "Opacité des panneaux, flou du verre, flou du fond, cadrage, vitesse, son. Chaque fond garde ses propres réglages."],
    ["👁", "Toujours lisible", "NoctysAI mesure ton fond et l'assombrit juste ce qu'il faut. La couleur de l'interface est tirée de ton image."],
    ["🌌", "Douze fonds animés dans la V2", "Aurore boréale, pluie sur vitre, sakura, voie lactée… avec le même effet de verre."],
    "1.5",
    ["🖤", "Interface V2", "Une toute nouvelle interface : barre noire avec le chat qui te suit du regard, page de discussion épurée, plus de dégradés ni d'étoiles. Elle est activée par défaut."],
    ["🔁", "V1 ou V2, au choix", "La V1 est toujours là, avec tes thèmes et tes fonds animés. Change avec Ctrl+Maj+U, dans Réglages, ou dans le menu ⋯ → Apparence."],
    ["🌗", "Sombre, clair ou comme Windows", "La V2 a aussi un mode clair et six couleurs. Menu ⋯ → Apparence."],
    ["🧭", "Toutes tes pages au même endroit", "Bouton « Tout » (ou Ctrl+Espace) : cherche une page, ouvre-la avec Entrée, épingle celles que tu utilises dans la barre de gauche."],
    "1.4",
    ["🐈‍⬛", "Un vrai Setup", "Une seule fenêtre et un seul bouton. Le chat te suit du regard et se remplit pendant l'installation. Le modèle conseillé pour ta carte est déjà choisi, et le même Setup met à jour ou répare NoctysAI."],
    ["🚪", "NoctysAI.exe", "L'icône ouvre maintenant un vrai programme, avec un écran d'ouverture dès le double-clic et une seule icône dans la barre des tâches."],
    ["🪶", "Installation plus légère", "Docker, Git et Node.js ne s'installent plus sans te demander : tu les actives si tu en as besoin."],
    ["🧹", "Désinstallation propre", "Depuis Paramètres → Applications, avec le choix de garder ou non tes conversations, ta mémoire et tes fichiers."],
    "1.3",
    ["🧍", "Personnages 3D refaits à neuf", "Nouveau moteur (three.js et three-vrm) : couleurs et contours fidèles, cheveux et vêtements qui bougent, vrais gestes des bras, marche, danse. Il lit tous les .vrm, et les .glb de Mixamo, Ready Player Me ou Blender."],
    ["📚", "Tes personnages ne disparaissent plus", "Modèles et animations sont rangés dans ton dossier utilisateur, plus dans le navigateur : tu les retrouves partout, même après une mise à jour. Le personnage du bureau montre enfin celui que tu as choisi."],
    ["💃", "Animations Mixamo directement", "Télécharge un mouvement en .fbx et glisse-le dans Animations : aucune conversion. Les .bvh et .vrma marchent aussi, sur tous les personnages."],
    ["🌅", "Décors animés", "Onze décors derrière ton personnage : studio, nuit, aube, océan, forêt, ville néon, sakura, espace, neige, pluie, ou ton image. Ils bougent, suivent la caméra et l'éclairent comme s'il y était."],
    ["🪄", "Il s'adapte à tout", "Cadrage selon la taille de la fenêtre, lumière selon le thème et l'heure, gestes selon ce qui se passe : il tape au clavier quand l'IA code, lit quand elle cherche, bouge en musique, s'endort si tu t'absentes. 24 gestes intégrés, à jouer depuis Animations ou en le demandant."],
    ["🏠", "Chambre 3D plus belle", "Ombres, lumière du jour ou de la lampe, ciel avec nuages ou étoiles, tapis, rideaux, et des gestes adaptés à chaque activité. Elle s'affiche correctement dans la fenêtre du personnage, meubles compris."],
    ["✈", "Telegram : ton IA dans ta poche", "Nouvelle page, désactivée par défaut (Réglages → Pages du menu). Écris, envoie une photo ou un vocal depuis ton téléphone. Le bot est privé : il ne répond qu'aux téléphones reliés avec un code. Il t'envoie aussi tes rappels et la fin des longues tâches."],
    ["🎮", "Un bot Discord plus malin", "Il regarde les images, connaît ce que tu lui apprends sur ton serveur, ignore qui tu veux et comprend !aide et !oublie. Si Discord refuse le jeton, il s'arrête et t'explique pourquoi."],
    ["⚡", "Vitesse réelle des modèles", "Le menu du modèle affiche la vitesse mesurée sur ton PC, et le tri « Les plus rapides » s'en sert."],
    "1.2",
    ["🎮", "Discord : ton IA sur tes serveurs", "Nouvelle page, désactivée par défaut (Réglages → Pages du menu). Ton IA répond sur Discord avec un compte bot officiel : modèle au choix, personnalité, mémoire par salon, anti-spam et journal. Le jeton est chiffré."],
    ["🚀", "Publier en un clic", "Sur GitHub, onglet Actions → « Publication » → « Run workflow » : le Setup et le zip sont construits et publiés tout seuls."],
    "1.1",
    ["🚀", "NoctysAI 1.1 sur GitHub", "Le code est publié sur github.com/imnoctys/NoctysAI. Chaque version y arrive avec Setup-NoctysAI.exe, le zip et leurs empreintes SHA-256, et ton NoctysAI se met à jour tout seul depuis là."],
    ["⚡", "Modèle par défaut rapide et polyvalent", "Qwen 3.5 9B sans filtre (ou NoctysIA:Uncensored-9B) devient le modèle conseillé et par défaut : il répond vite, utilise les outils, code et ne sature plus la carte. Les plus gros restent proposés (« tient tout juste »)."],
    ["🛠️", "Fini les plantages « EOF »", "Si le moteur plante, même avec un petit modèle, NoctysAI relance Ollama en mode compatibilité (sans Flash Attention) et le garde. Les défis prennent aussi un modèle qui tient sur la carte, et un plus léger après un plantage."],
    ["🖱️", "Contrôle du PC depuis le chat", "Bouton « Contrôle du PC » : l'IA agit directement (fenêtres, applis, musique, volume, navigateur) sans te demander à chaque fois. Échap arrête tout, partout dans Windows. Coupé tout seul après 30 min."],
    ["🔎", "Trier les modèles", "Dans le menu du modèle : les plus rapides, les plus intelligents, les plus légers ; filtres Sans filtre, Tient sur la carte, Images, Code."],
    ["🧍", "Le personnage arrive vraiment sur le bureau", "L'interrupteur « Sur le bureau » lance enfin le personnage (et installe sa fenêtre si besoin), et le ferme quand tu l'éteins. Son état réel s'affiche à côté."],
    ["🏠", "Chambre 3D", "Vue par la fenêtre au choix (aurore, espace, ville néon, pluie, sakura, océan), fond derrière la pièce (dégradés ou ton image), et tes animations jouées pour danser, saluer, s'étirer… avec une bibliothèque d'animations gratuites."],
    ["💿", "Installateur classique", "Un vrai assistant d'installation Windows, en blanc : bienvenue, informations, conditions, dossier, modèle, options, prêt, installation, fin. Les fonctions en plus s'ajoutent ensuite dans Réglages → Composants."],
    ["⏻", "Fermer ferme tout", "Fermer la fenêtre arrête le serveur, le modèle, Ollama, la VM et la sandbox, les serveurs MCP, le personnage du bureau et les défis en cours (sauf si tu as choisi de garder l'IA en arrière-plan)."],
    ["🧭", "Nouvel assistant d'installation", "Une vraie fenêtre Windows, sans navigateur : guide rapide, conditions à lire et accepter, choix du dossier, du modèle (celui conseillé pour ta carte en premier), des fonctions et des options, puis l'installation étape par étape. Il met aussi à jour une installation existante en gardant tout."],
    ["💜", "Fait avec Claude", "NoctysAI a été entièrement conçue et programmée avec Claude, l'IA d'Anthropic. Les crédits sont dans Réglages → À propos, dans l'installateur et dans les documents légaux."],
    ["🧹", "Plus aucune trace d'Edge", "Ni la fenêtre, ni l'installation, ni l'agent web n'ouvrent Microsoft Edge : Chrome, Brave, Chromium ou ton navigateur par défaut."],
    ["🪟", "La fenêtre s'ouvre à nouveau", "Si le dossier de préférences de Windows refuse l'écriture, NoctysAI en prend un autre au lieu de rester bloquée. Plus jamais de fenêtre Edge en secours : Chrome, Brave ou ton navigateur par défaut."],
    ["🛡️", "Fini « Voulez-vous exécuter ce fichier ? »", "Les fichiers venus d'un zip téléchargé ne sont plus marqués « venant d'Internet » : Windows ne pose plus la question à chaque lancement."],
    ["💿", "Setup-NoctysAI.exe", "Un seul fichier à double-cliquer : il installe NoctysAI, ou met à jour celle que tu as déjà en gardant tout (conversations, mémoire, modèles, réglages)."],
    ["🌐", "Navigateur de l'IA sans attente", "Chromium (version sans fenêtre, plus légère) se télécharge en arrière-plan : l'installation ne l'attend plus. L'IA s'en sert dès qu'il est prêt."],
    ["🐳", "Docker ne bloque plus rien", "NoctysAI s'ouvre même si Docker Desktop est bloqué ou cassé, et ne lance plus jamais Docker Desktop deux fois (l'erreur « launcher.lock : Access is denied »)."],
    ["🩺", "Diagnostic plus complet", "Le diagnostic vérifie maintenant les composants, l'installeur rapide, l'icône du bureau et l'inscription dans Windows, avec un bouton Réparer pour chacun (recréer l'icône, inscrire NoctysAI, installer uv)."],
    ["⚡", "Toutes les installations passent par uv", "Voix (Piper, Kokoro, edge-tts), Whisper, browser-use, réparations du diagnostic : tout s'installe avec uv, en parallèle, et repasse par pip seulement en cas de souci. Sur un PC neuf, Python lui-même s'installe en quelques secondes."],
    ["🧩", "« Installer » directement dans la conversation", "Si l'IA a besoin d'un composant absent (la voix, Word…), une carte apparaît dans le chat avec un bouton Installer."],
    ["🧩", "Installation beaucoup plus rapide", "Le cœur de NoctysAI est léger et s'installe en parallèle avec uv (environ 5 fois plus vite que pip mesuré ici, plus encore sur une petite connexion). Voix, navigateur de l'IA, Word, code, vidéo deviennent des composants optionnels : Réglages → Composants, un clic chacun."],
    ["🖥️", "Un vrai programme Windows", "NoctysAI apparaît dans Paramètres → Applications avec sa version et un bouton Désinstaller (tes données sont gardées par défaut). L'icône du bureau est recréée si elle disparaît, et la fenêtre a enfin sa propre icône dans la barre des tâches."],
    ["📲", "Télécommande sur le téléphone", "Onglet PC : musique, volume, afficher le bureau, verrouiller le PC, arrêt d'urgence, et voir l'écran (option, masqué devant une banque ou un gestionnaire de mots de passe). Envoie aussi des photos à l'IA, change de conversation, arrête une réponse, et ajoute NoctysAI à l'écran d'accueil."],
    ["📦", "Setup.exe sur GitHub", "Chaque version publiée sur GitHub fournit un installateur Setup-NoctysAI.exe en plus du zip, avec son empreinte SHA-256."],
    ["📸", "Photos d'avancement de la VM", "Quand l'IA construit et teste un programme dans sa machine Linux, elle t'envoie une photo à chaque étape (appli lancée, tests passés, résultat) : en direct au-dessus du message, dans l'activité, puis en galerie dans sa réponse. Les projets se retrouvent dans Machine virtuelle → Projets, à récupérer en .zip."],
    ["📚", "Bibliothèque de documents", "Dépose PDF, Word, Excel, PowerPoint, texte ou code dans des collections. L'IA cherche dedans (sens + mots exacts) et cite la page : « contrat.pdf, p. 2 ». Une collection « active » est consultée à chaque question."],
    ["👥", "Mode Équipe", "Un modèle planifie, le tien exécute avec ses outils, un troisième relit et fait corriger. Bouton 👥 à côté de Rapide/Auto/Ultra."],
    ["📱", "NoctysAI sur ton téléphone", "Sur ton Wi-Fi uniquement : relie un téléphone avec un QR code et un code à 6 chiffres, puis discute depuis /m. Les actions sensibles restent réservées au PC."],
    ["🖥", "Profils de machine", "Standard, Puissante ou Station de travail : contexte, modèles chargés en même temps, requêtes parallèles et plusieurs cartes graphiques réglés pour ton PC (Modèles → Profil de la machine)."],
    ["🎬", "Studio vidéo", "Images + texte (ou écrit par l'IA) + voix → vidéo MP4 sous-titrée avec zooms doux, en 9:16, 16:9 ou 1:1."],
    ["❖", "Modèles de conversation", "Prof, Correcteur, Brainstorming, Traducteur, Coach, Revue de code, Entretien d'embauche, Résumé… et les tiens (bouton « Modèles » sous « Nouvelle conversation »)."],
    ["🔎", "Ctrl+K cherche partout", "Conversations, mémoire, documents et fichiers, en plus des commandes. Export des conversations en Word, page web et PDF."],
    ["🎁", "Packs à partager", "Exporte tes thèmes, personnages, modèles de conversation et recettes dans un fichier .noctys-pack, importe ceux de tes amis (aperçu d'abord, jamais de code ni de clé)."],
    ["⬆", "Mises à jour par GitHub", "Les versions publiées sur GitHub sont téléchargées, vérifiées par empreinte SHA-256, puis installées en quelques secondes. Icône près de l'horloge et Ctrl+Alt+N pour faire apparaître NoctysAI."],
    ["⚡", "Mises à jour en quelques secondes", "Le serveur se met à jour lui-même : seuls les fichiers modifiés sont remplacés, sans fenêtre noire ni arrêt de Docker ou d'Ollama. Tu vois chaque étape en direct. Si la nouvelle version ne démarre pas, l'ancienne revient toute seule."],
    ["🪟", "Une vraie application", "NoctysAI s'ouvre dans sa propre fenêtre Windows (WebView2, déjà intégré à Windows) au lieu d'un navigateur à part : moins de mémoire, une seule instance, taille retenue. Fermer la fenêtre arrête l'IA et libère la mémoire (réglable)."],
    ["🧾", "Installation graphique et conditions claires", "« Installer NoctysAI » : une fenêtre en 8 étapes, avec conditions d'utilisation, confidentialité et licences, ta machine, le choix du modèle, les options et de vraies barres de progression."],
    ["💾", "Tes préférences te suivent", "Thème, fond, panneaux… sont aussi gardés côté serveur : tu les retrouves dans la nouvelle fenêtre."],
    ["🧠", "18 modèles NoctysIA sans filtre", "NoctysIA:Uncensored de 0,8 à 120 milliards de paramètres, plus Vision, Code, Think et Roleplay, construits sur les meilleures bases « abliterated » et réglés pour ta carte graphique. Le phare NoctysIA:Uncensored-9B garde aussi son nom NoctysIAFastUncensored. Modèles → Famille NoctysIA : les conseillés en un clic, avec banc d'essai."],
    ["🛒", "Marketplace IA", "Des milliers de modèles Hugging Face par rayon (discussion, code, vision, jeu de rôle, raisonnement, petits, français), triés par tendance ou téléchargements, filtrés selon ta carte. Installe-les tels quels ou « En faire un NoctysIA »."],
    ["🗄", "Aucune conversation perdue", "Supprimer met à la corbeille (30 jours). Archive pour cacher sans supprimer. Une version est gardée avant chaque régénération ou modification. Tout exporter en .zip et réimporter. Écriture sûre même en cas de coupure."],
    ["🌌", "52 nouveaux thèmes animés", "Espace, pierres, nature de nuit, villes, matières, ambiances, météo et saisons, avec 16 nouveaux fonds : pluie sur vitre, méduses, sakura, voie lactée, orage, soleil synthwave, ville la nuit, galaxie spirale, plancton qui fuit ta souris… Survole un thème pour l'essayer en direct."],
    ["◐", "Thèmes réactifs", "En option : l'accent suit l'émotion du personnage, le fond accélère avec la musique, les couleurs suivent l'heure."],
    ["🩺", "Plus jamais de page blanche", "Une page vide explique pourquoi (serveur à redémarrer, erreur) avec « Réessayer » et « Redémarrer le serveur ». Un bandeau prévient si une nouvelle version est installée mais pas encore lancée."],
    ["🎨", "Couleurs VRM 1.0 justes", "Les teintes des modèles VRM 1.0 sont converties correctement : fini les cheveux trop magenta."],
    ["🛠", "Tout ce qui était vide marche", "Sûreté, Compagnon, Aujourd'hui, émotions, personnages, jeux, statistiques : le serveur chargeait sans eux (ils étaient écrits après la ligne qui le démarre). Corrigé, avec un garde-fou pour que ça ne revienne pas."],
    ["🖥", "Deuxième écran réparé", "Le personnage remplit toute sa case (il était coupé en haut) et un modèle qui ne s'affiche pas est réessayé, avec la raison à l'écran au lieu de « Choisis ton personnage »."],
    ["🔊", "Voix sans clé", "Si le moteur choisi n'a pas de clé (ElevenLabs…), elle passe pour de bon sur la voix neuronale gratuite au lieu de te le redire à chaque réponse."],
    ["🎙", "Elle apprend ta voix", "10 phrases guidées (2 minutes) : jauge en direct, contrôle de la qualité, seuil calibré pour toi. Elle te reconnaît, peut ne réagir qu'à toi, apprend comment tu dis son nom et continue de s'affiner en t'écoutant. Pareil pour tes amis, avec leur accord."],
    ["✨", "Configurer en 2 minutes", "Un assistant en 6 étapes : personnage, caractère, voix, écoute, actions sur le PC, bureau."],
    ["🎭", "20 caractères tout prêts", "Tsundere, kuudere, dandere, deredere, himedere, genki, chuunibyou, gameuse, mentor, coach, zen, dramatique, espiègle… : façon de parler, émotions de base et réactions changent d'un clic."],
    ["🛒", "Marketplace du personnage", "Quatre rayons : modèles 3D, animations (.vrma repérées dans tes téléchargements, sites où en trouver), voix et caractères. Uniquement de vrais contenus de créateurs, avec leur licence ; au premier lancement, un vrai personnage VRoid (CC0) remplace la silhouette."],
    ["🧍", "Page Compagnon", "Tout ce qui fait vivre ton personnage au même endroit : plus de 80 réglages avec recherche, par personnage ou par situation (jeu, musique, Discord, nuit, travail), ambiances toutes prêtes, export et import."],
    ["🎞", "Images par seconde", "30 par défaut, de 10 à 144, moins au repos, et baisse automatique si le PC rame."],
    ["🔀", "Règles « si… alors… »", "« Si Discord est ouvert, pas d'anecdotes », « après 23 h, 15 images par seconde » : sans coder."],
    ["💗", "Vraies émotions", "Joie, tristesse, colère, inquiétude, surprise, tendresse, fierté, gêne, ennui, curiosité : elles montent et retombent. Elle décide, dans tes limites, ou c'est toi."],
    ["⚡", "Actions sur ton PC", "« Ferme cet onglet », « mets pause », « mets Discord et Code côte à côte » : une liste d'actions précises, annoncées ou à confirmer, avec annuler et un bouton d'arrêt. Jamais de mots de passe, banques ni paiements."],
    ["🎵", "Elle sait ce que tu écoutes", "Titre et artiste donnés par Windows ; elle peut danser et te raconter une anecdote vérifiée sur le web."],
    ["👂", "Écoute et Discord (préparés)", "Mot de réveil à trois filtres, profils vocaux avec accord de chaque personne, réponse quand on l'appelle sur Discord. Désactivé par défaut, à brancher sur ton PC."],
    ["🧩", "Modules et profil matériel", "Coupe tout sauf ce que tu veux (« Compagnon seul ») ; ce que ton PC ne peut pas faire tourner est désactivé avec la raison."],
    ["🎭", "Plusieurs personnages", "Crée un prof, un coach, un compagnon de jeu… chacun avec son nom, sa personnalité, son modèle 3D et sa voix. 🎭 dans la fenêtre du personnage pour passer de l'un à l'autre."],
    ["💃", "Animations importées", "Importe des danses et gestes .vrma (ou .glb Mixamo) : ils marchent sur tous tes personnages, et l'IA peut les jouer quand tu lui demandes « danse ! »."],
    ["🙂", "Une humeur qui évolue", "Joie, énergie, attachement : elle change avec vos échanges, tes 👍 et les parties de jeu. Ça se voit sur son visage et dans son ton."],
    ["👂", "« Hey Nyx »", "Réveil à la voix (bouton 👂) : dis son nom pour lui parler sans toucher le clavier. Elle commence à répondre pendant qu'elle écrit, et tu peux lui couper la parole."],
    ["🎲", "Jouer avec elle", "Morpion (3 niveaux), quiz sur le thème de ton choix écrit par l'IA, devine le nombre : elle réagit, se réjouit ou fait la moue."],
    ["📌", "Toujours au-dessus", "Une petite fenêtre avec ton personnage qui reste par-dessus tes autres applications (Chrome ou Edge)."],
    ["💡", "Chambre vivante", "La lampe s'allume quand elle s'en approche ou s'installe pour lire ou travailler."],
    ["☀", "Nouvelle page Aujourd'hui", "Bonjour, date, météo de ta ville, ce qui est au programme (rappels et routines), les nouvelles de l'IA, ce qu'elle a fait pendant ton absence, et de quoi reprendre là où tu t'es arrêté."],
    ["✦", "Capture rapide", "Une seule barre : « Rappelle-moi demain à 9 h d'appeler Léa » crée un rappel, « Chaque matin à 8 h… » propose une routine, le reste part à l'IA."],
    ["🔁", "Routines en français", "« Chaque matin à 8 h », « en semaine à 18 h », « le lundi à 9 h », « toutes les 2 heures » : l'heure est comprise, la prochaine exécution affichée."],
    ["⚡", "Recettes", "Tes demandes fréquentes en un clic, avec des {trous} à remplir : « Résume {sujet} en {nombre} points ». ⚡ sous un de tes messages pour en faire une recette."],
    ["📣", "L'IA te prévient", "Tâches et routines finies, prix qui baisse, info importante : dans Aujourd'hui et en notification Windows (outil notify_user)."],
    ["📸", "Demander sur mon écran", "Ctrl+Maj+Espace (ou 📸) : une capture de ce que tu regardes, jointe à ta question."],
    ["🧠", "Ce que l'IA sait de toi", "Mémoire : chercher, filtrer par étiquette, corriger un souvenir, l'épingler (toujours en tête de l'IA) ou le faire oublier."],
    ["⛨", "Nouvelle page Sûreté", "Un indice de sûreté, et tout au même endroit : sauvegardes, coffre, modes, check-up qui répare, journal de l'IA et rapport de test."],
    ["💾", "Sauvegardes", "Chaque jour toute seule (7 gardées), ou en un clic. « Pour un autre PC » : les mots de passe sont rechiffrés avec ta phrase secrète. Restauration par glisser-déposer, avec une sauvegarde de sécurité juste avant."],
    ["🔐", "Coffre verrouillé par code", "Un code PIN pour voir un mot de passe ou un code 2FA, et pour que l'IA utilise tes comptes (elle te demande le code au bon moment). Se reverrouille tout seul."],
    ["🕶", "Mode invité", "Pour prêter ton PC : conversation à part, sans ta mémoire, tes comptes, tes e-mails ni ton profil. Tout est effacé en sortant."],
    ["🌙", "Économie d'énergie", "Le modèle libère la carte graphique après X minutes sans t'en servir (pour jouer), et se recharge tout seul."],
    ["🩺", "Check-up qui répare", "« Réparer » à côté de chaque problème connu (Ollama, modèle manquant, Docker, VM, voix, modules Python, journaux), ou « Tout réparer »."],
    ["🧾", "Journal de l'IA", "Tout ce qu'elle a fait, par jour et par catégorie (fichiers, web, comptes, commandes…), avec recherche, échecs et export CSV. Jamais les secrets."],
    ["🧪", "Rapport de test", "Coche ce qui marche ou pas, ajoute tes remarques : un .zip anonymisé (e-mails, chemins, clés, IP masqués) à envoyer pour corriger."],
    ["🚀", "NoctysAI 1.0", "La première version officielle : tout ce qui a été construit (personnage 3D et sa chambre, voix, navigateur et VM pilotés par l'IA, comptes, extensions) vérifié de bout en bout."],
    ["🔗", "Extensions depuis un lien", "Extensions → Marketplace : colle un lien GitHub (dépôt, dossier ou fichier), npm ou PyPI dans la recherche. NoctysAI lit le dépôt et propose ce qui s'installe : skills (SKILL.md, « Installer les N skills » d'un coup), serveur MCP Node ou Python (même non publié), plugin. Les clés citées dans le README sont proposées dans le formulaire. Rien d'installable ? « Créer un outil avec l'IA » l'enveloppe. L'IA sait le faire aussi (market_from_link)."],
    ["🩺", "Check-up complet", "Système → Diagnostic vérifie aussi Internet, les voix, les serveurs MCP (avec ceux en erreur), la sécurité des comptes et la taille des journaux, avec quoi faire pour chaque point."],
    ["☑", "Plusieurs comptes d'un coup", "Comptes → « Sélectionner » : coche des comptes puis autorise/interdis l'IA, ajoute une étiquette, archive ou retire en une fois. « Historique » montre quand et pour quoi l'IA a utilisé chaque compte."],
    ["■", "Tu peux arrêter l'IA qui navigue", "La vue en direct a un bouton « Arrêter » et compte les étapes. Le pilote sait aussi choisir dans une liste, attendre une page lente, prendre des notes pour comparer plusieurs pages, et s'arrête tout seul s'il tourne en rond."],
    ["🧩", "Extensions plus claires", "Tri (populaires, A → Z, installés d'abord), filtre « seulement sans clé », nombre de résultats, onglets qui ne sont plus coupés, et un message lisible quand une source est hors ligne."],
    ["✎", "Menu à ton goût, plus facile à trouver", "Bouton « Personnaliser le menu » en bas de la barre latérale : masquer, réordonner, renommer, épingler."],
    ["🎵", "Plus de pastille Spotify envahissante", "Tant que Spotify n'est pas configuré, la pastille reste rangée ; le bouton ♫ du haut l'ouvre."],
    ["💎", "Chambre en UHD", "Sa chambre → Décor → Qualité : Standard, Haute (éclairage réaliste, textures 2K) ou UHD 4K (rendu jusqu'à 4K, textures 4K). Une vraie lampe éclaire la pièce le soir."],
    ["🌅", "Lumière à ton goût", "Décor : moment de la journée (selon l'heure, jour, coucher de soleil, nuit), lampe allumée ou éteinte, luminosité et teinte chaude/froide."],
    ["↶", "Annuler / rétablir", "En mode « Disposer » : Ctrl+Z et Ctrl+Y (ou les boutons) annulent chaque déplacement, rotation, ajout ou suppression."],
    ["🗂", "Panneau de la chambre en onglets", "Sa vie · Meubles · Décor : tout est rangé, plus besoin de faire défiler."],
    ["★", "Voix favorites", "Studio voix : ☆ sur une voix la garde en favorite ; la barre des favorites passe d'un moteur à l'autre en un clic."],
    ["♥", "Coups de cœur du marketplace", "♡ sur un modèle ou un objet le garde dans « Coups de cœur », avec son image, pour le retrouver sans chercher."],
    ["🔑", "Comptes plus simples", "« Se connecter à » tout en haut, tri (récents, A → Z, alertes), bouton « Se connecter » sur chaque compte (l'IA s'y connecte sans voir le mot de passe) et profils du navigateur repliés."],
    ["✥", "Dispose sa chambre comme dans Blender", "Sa chambre → « Disposer » : clique un objet (boîte lumineuse), glisse-le où tu veux, même posé sur un meuble. Rotation à 360°, taille, hauteur, dupliquer, retirer. Clavier : Q / E tourner, + / − taille, ⇞ / ⇟ hauteur, Ctrl+D, Suppr. Tout est gardé."],
    ["🖼", "Bibliothèque d'objets avec images", "Sa chambre → « ＋ Objets » : Poly Haven, Khronos glTF (canapés en velours, chaises, lanternes, échiquier…), Poly Pizza, Sketchfab et tes propres .glb, avec la photo de chaque objet ; un clic et il est posé. Jusqu'à 24 objets."],
    ["⚡", "Trois nouvelles voix", "Studio voix : Cartesia Sonic (ultra-réaliste, émotion choisie ou devinée phrase par phrase), Inworld (lèvres calées au mot près) et Kokoro, une voix neuronale qui tourne sur ton PC sans Internet."],
    ["📶", "La voix ne coupe plus", "Sans Internet, une voix installée sur ton PC (Kokoro ou Piper) prend le relais toute seule."],
    ["🐈", "Installateur vivant", "install.bat : ciel étoilé qui défile, étoiles filantes, logo NOCTYS en vague de couleurs, le chat mascotte qui cligne des yeux et saute de joie à la fin, astuces tapées lettre par lettre."],
    ["🛡", "Installateur robuste", "Téléchargements réessayés tout seuls après une coupure (et repris où ils en étaient), vérification du dossier (pas depuis le .zip, droits d'écriture), fichiers débloqués, Python réinstallé en cas d'échec."],
    ["🐟", "De vraies voix, et la tienne", "Studio voix : la bibliothèque Fish Audio (des milliers de voix avec photo et extrait) et celle d'ElevenLabs, recherche sur le site ; « Cloner ma voix » crée ta propre voix en 20 secondes. Plus aucune voix de Windows."],
    ["💇", "Cheveux et vêtements qui bougent", "La physique des modèles VRM (spring bones) est gérée : cheveux, jupes et rubans suivent les mouvements et rebondissent."],
    ["👄", "Lèvres plus naturelles", "La bouche suit les vrais sons du français (ou, an, on, ch…), anticipe le son suivant et se ferme net sur m, b, p."],
    ["🪪", "Fiche de chaque personnage", "Mes modèles → Fiche : lèvres, regard, clignements, émotions, physique, corps ; essai en direct, renommer, favori, exporter."],
    ["🧱", "Vraie chambre", "Sol et murs en vraies textures (parquet, carrelage, plâtre, briques… Poly Haven), au choix."],
    ["🌐", "L'IA pilote le web plus facilement", "/web dans le chat : décris la tâche, un pilote enchaîne les actions sur le site et tu le vois en direct dans une petite fenêtre (« Prendre la main » possible). Modèles → Pilote du navigateur."],
    ["🎛", "Centre de contrôle plus clair", "Vrais logos et une couleur par service ; l'état « allumage… / arrêt… » remplace la barre violette qui tournait."],
    ["🔑", "Comptes plus simples", "« Se connecter à » : GitHub, Google, Groq… en un clic, le compte s'enregistre tout seul ; vrais logos des services."],
    ["🛋", "Meubles choisis sur les vrais sites", "Sa chambre → « Changer » sur un meuble : les photos des modèles, et « Plus de choix en ligne » ouvre Poly Haven, Sketchfab ou Poly Pizza filtrés (lit, bureau, lampe…) ; « Mettre comme lit » l'installe."],
    ["🧭", "Elle contourne les meubles", "Dans sa chambre, elle calcule son chemin autour du lit, du bureau et des fauteuils au lieu de les traverser."],
    ["👆", "Clique dans sa chambre", "Clique sur un meuble : elle s'en sert (lit → sieste, bureau → ordinateur, fauteuil → lecture…). Clique sur le sol : elle y va."],
    ["🪴", "Tes objets dans sa chambre", "Marketplace 3D → Poly Haven → « Dans la chambre » : plantes, lampes, statues, horloges… jusqu'à 10 objets, à tourner ou déplacer."],
    ["🎨", "Murs, sol et lumière", "Choisis la couleur des murs et le sol ; la lumière de la chambre suit l'heure (jour, coucher de soleil, nuit)."],
    ["🏠", "Sa chambre 3D", "Ton personnage a sa chambre, meublée avec de vrais modèles 3D du marketplace (Poly Haven, CC0) : lit, bureau, ordinateur, fauteuil, étagère, plante… à choisir et tourner comme tu veux. Quand tu ne lui parles pas, un petit modèle IA (ou des règles) choisit ce qu'elle fait : lire, dormir, travailler, danser… avec une pensée dans une bulle. Quand tu écris, elle vient vers toi. Bouton 🏠 dans la fenêtre du personnage, Ctrl+K, ou module du double écran."],
    ["🔑", "Ajouter un compte en te connectant", "Comptes → Ajouter un compte ouvre seulement le navigateur de l'IA : tu te connectes, le compte s'enregistre tout seul (site, identifiant, mot de passe chiffré)."],
    ["🎭", "Vrais personnages VRoid", "Les personnages officiels de VRoid Studio, en un clic dans le marketplace : la bouche suit la voix, regard, clignements, émotions."],
    ["⚡", "Marketplace 3D bien plus rapide", "Miniatures réduites et gardées sur le PC, chargées en parallèle : elles apparaissent presque tout de suite."],
    ["😶", "Bouche fermée au repos", "Les personnages ne gardent plus la bouche ouverte : elle ne bouge que quand ils parlent."],
    ["🔇", "Plus de voix surprise", "Les réponses ne sont plus lues toutes seules sans que tu l'aies demandé (mode voix ou « Lire les réponses »)."],
    ["🎛", "Contrôle : personnage, voix et écrans", "Mode 3D, modèle, chambre, lecture à voix haute, conversation vocale, double écran : tout dans Contrôle."],
    ["☾", "Plus de mode clair", "NoctysAI reste toujours sombre : les thèmes clairs ont disparu. Si tu utilisais un thème clair, l'app repasse sur Noir ; tous les thèmes sombres, noirs et animés restent là."],
    ["⚡", "Le bon modèle pour chaque mode", "Rapide prend maintenant un modèle rapide ET intelligent (vitesse mesurée sur ton PC, taille, nom « rapide »…), Ultra le plus fort qui tient en mémoire. Ou choisis toi-même le modèle exact de chaque mode : Modèles → Modèle par mode."],
    ["✂", "Retouche tes photos", "Studio images → Importer des photos (PNG, JPG, WebP, GIF…), ou glisse-les / colle-les : recadrage libre ou au format, rotation, 10 réglages, 11 filtres, texte, cadre et coins arrondis, export PNG/JPG/WebP. En fond d'écran ou en photo de profil en un clic."],
    ["🪄", "Transformer une photo avec l'IA", "« Transformer avec l'IA » : ta photo en style anime, peinture, coucher de soleil… avec Stable Diffusion sur ta carte graphique (Forge / AUTOMATIC1111)."],
    ["🧍", "Caméra libre sur le personnage", "Glisse pour tourner autour du personnage 3D, molette pour zoomer, clic droit pour monter ou descendre, double-clic pour recentrer."],
    ["🌐", "Profil du navigateur dans la VM", "Onglet Machine virtuelle : choisis un profil (Perso, Travail…) et ouvre une adresse directement dedans."],
    ["⬆", "Mises à jour automatiques", "Télécharge simplement le nouveau NoctysAI.zip : l'app le trouve toute seule et te le propose avec ses nouveautés. Ou en mode « Installer toute seule », elle s'installe quand l'IA ne fait rien. Le code est vérifié avant l'installation, une sauvegarde est faite, et l'ancienne version revient automatiquement si la nouvelle ne démarre pas."],
    ["🌐", "Profils du navigateur", "Comme dans Chrome : un profil par compte Google (Perso, Travail…), chacun avec ses connexions. L'IA prend toute seule le bon profil selon le site ou le compte qu'elle utilise. « Créer un profil pour chaque compte Google » en un clic (onglet Comptes)."],
    ["⚡", "API gratuites en 2 minutes", "Modèles → Par API → Démarrage express : Groq, OpenRouter, Gemini, Cerebras, Mistral, GitHub. Ouvre, copie la clé, reviens : c'est branché. Ou l'IA crée tout avec ton compte Google, dans sa VM."],
    ["🙂", "Mon profil", "Ta pastille en bas du menu : comment l'IA t'appelle, tu ou vous, accords, ton préféré, qui tu es, ce qu'elle doit éviter, et ta photo (ou un émoji) à côté de tes messages. Tu peux aussi lui dire « appelle-moi Léo »."],
    ["☰", "Menu personnalisable", "Clic droit sur le menu de gauche : masque, réordonne, renomme, épingle tes favoris, affichage icônes seules ou confortable."],
    ["🧍", "Personnages plus vivants", "Léger balancement au repos et petits mouvements de tête quand l'IA parle, même sans animation dans le modèle."],
    ["🖥", "Double écran : tu pilotes tout d'ici", "Nouveau bouton « Double écran » dans la barre de gauche (ou Ctrl+Maj+2). Tu vois si la fenêtre est ouverte et sa taille, tu l'ouvres, la fermes, la recharges, la passes en plein écran ou l'identifies à distance. Tu détectes tes écrans et la places sur celui de ton choix. Un éditeur visuel te laisse glisser les cadres, changer leur taille, en ajouter, régler chaque module et enregistrer tes dispositions."],
    ["🧩", "Nouveaux modules pour le deuxième écran", "Images (dernière image ou diaporama), Tâches de fond, Musique (titre Spotify en cours, pochette, progression), Message (ton texte en grand). Plus des options par module : taille du texte, sous-titres, personnage sans cadre, secondes, rappels…"],
    ["🎙", "Dictée sur ton PC (Whisper)", "Studio voix → Dictée → Whisper : ta voix est transcrite par ta carte graphique, sans Internet. Ça marche avec le micro de la barre de saisie et la conversation vocale, qui détecte toute seule la fin de ta phrase. Installation en un clic, bouton pour tester."],
    ["✨", "Finitions", "Les boutons du haut ont tous le même style, et le deuxième écran se remplit sans trous."],
    ["🖼", "Studio images", "Crée des images gratuitement : avec ta carte graphique si Stable Diffusion (Forge, AUTOMATIC1111 ou ComfyUI) tourne, sinon en ligne avec FLUX, sans compte. Styles, formats, graine, galerie, et « Fond d'écran de l'app » en un clic. Demande aussi à l'IA « dessine-moi… » : l'image apparaît dans sa réponse."],
    ["🗣", "L'IA change de voix quand tu lui demandes", "« Prends une voix masculine plus grave », « parle avec un accent belge » : elle choisit la voix et te la fait écouter."],
    ["🎙", "De vraies voix IA, gratuites", "Studio voix : voix neuronales Edge (Denise, Henri, Vivienne…, sans compte), Piper qui tourne sur ton PC sans Internet, ElevenLabs (compte gratuit) et Google Gemini (tu lui dis comment parler : joyeuse, chuchotée…). Écoute chaque voix, règle-la, et les lèvres du personnage suivent chaque mot."],
    ["🖥", "Mode double écran", "Une deuxième fenêtre pour ton autre écran : personnage 3D, réponse en direct, réflexion, activité, système, horloge, notes. Disposition, tailles, fond, texte : tout se règle et s'applique en direct (bouton à deux écrans en haut)."],
    ["🧍", "Des personnages style VRoid", "Plus de personnages dessinés : le marketplace met en avant les personnages VRM (VRoid Hub, Booth, Open Source Avatars). Télécharge-en un sur VRoid Hub, il apparaît tout seul et devient l'IA."],
    ["◎", "Choisis le modèle exact", "Rôles, assistants, barre de saisie : un sélecteur avec TOUS tes modèles, ceux du PC et ceux par API, avec leurs logos, la vitesse, « gratuit », « non censuré », et une recherche."],
    ["★", "Assistants repensés", "Crée tes propres assistants, ajoute des mots qui les déclenchent et des actions en un clic, teste « qui répondrait à… », ou force-en un avec « @code », « @mail »… Une étiquette dans le chat montre lequel a répondu."],
    ["🧩", "Outils GitHub qui s'ajoutent vraiment", "Plus besoin de Git sur le PC. Un dépôt qui n'est pas un plugin est transformé en outil par l'IA (elle corrige son code si besoin), et un échec n'est plus affiché comme un succès."],
    ["🎨", "Personnalisation plus simple", "Onglets par section, recherche dans tous les réglages, modèles complets filtrables (sombres, clairs, animés, sobres) et « Au hasard »."],
    ["⚡", "Mode Rapide plus juste", "En conversation simple, l'IA reçoit une consigne courte et exacte sur qui elle est et ce qu'elle sait faire : fini les « Windows 10, sans Internet, sans identité »."],
    ["⏰", "Rappels", "Dis « rappelle-moi dans 20 min de sortir le linge » ou « chaque lundi 9h : réunion » : l'IA te prévient à l'heure avec une carte, un son, une notification Windows et sa voix. La cloche en haut liste tes rappels ; « Plus tard » repousse de 10 min."],
    ["✎", "Réécrire en un clic", "Sous la dernière réponse : plus court, plus détaillé, plus simple, en liste, plus pro ou en anglais."],
    ["❝", "Sélectionner pour demander", "Surligne un passage d'une réponse : « Expliquer », « Citer » dans ta question, ou « Copier »."],
    ["☰", "Sommaire de la conversation", "Dans les longues conversations, un bouton en haut à droite liste tes questions pour y sauter directement."],
    ["🗂", "L'IA se souvient de vos anciennes conversations", "« Tu te souviens du script de la dernière fois ? » : elle cherche dans tes conversations passées et relit le bon passage. Et quand le début d'une longue conversation est résumé, une pastille te montre ce qu'elle a gardé."],
    ["🧍", "Glisser un .vrm sur le chat", "Dépose un .vrm ou un .glb sur la conversation : il devient directement l'avatar 3D de l'IA."],
    ["📦", "Importer un .zip (et plus)", "Marketplace → Importer : un .zip de VRoid Hub, Booth, itch.io ou Open Game Art (le modèle est trouvé dedans, même dans un zip dans le zip, et la licence de l'auteur est gardée), un dossier .gltf + textures, un .obj, un .vrm ou un .glb. Les .zip récents de tes Téléchargements apparaissent aussi."],
    ["🏛", "Encore plus de sites", "Poly Haven intégré (objets CC0, téléchargement direct), et des liens vers VRoid Hub (gratuits), Open Game Art, Smithsonian 3D, NASA 3D, itch.io, en plus de Sketchfab, Poly Pizza, Booth, Quaternius, KayKit et Kenney."],
    ["🧠", "L'IA garde le fil des très longues conversations", "Quand une conversation devient trop longue pour le modèle, le début est résumé automatiquement (faits, décisions, noms, chiffres) au lieu d'être oublié."],
    ["🪞", "L'IA choisit son apparence", "Demande-lui « trouve-toi un avatar de robot » : elle cherche dans le marketplace et enfile le modèle elle-même."],
    ["🖼", "Images des personnages", "Chaque personnage a son portrait : les 15 personnages prêts et tes personnages gardés sont dessinés en vignette, les modèles importés sont photographiés automatiquement, et les images du marketplace passent par l'app (gardées en cache, visibles même hors connexion)."],
    ["★", "Recommandés pour l'IA", "Nouvelle vitrine du marketplace : les modèles VRM faits pour une IA qui parle. Chaque modèle affiche sa compatibilité (★★★ lèvres + regard + émotions)."],
    ["🎚", "Chaque modèle s'ajuste", "« Ajuster ce modèle » : ouverture des lèvres, suivi de la souris, zoom, hauteur, retourner s'il te tourne le dos (détecté tout seul quand c'est possible), test des lèvres."],
    ["😊", "L'IA joue avec son visage", "L'avatar prend l'air de la réponse (joie, excuse, surprise…) et l'IA peut choisir elle-même une expression (outil avatar_expression)."],
    ["🛒", "Marketplace 3D 100 % gratuit", "Bouton 🛒 sur l'avatar (ou Ctrl+K « Marketplace ») : cherche dans Open Source Avatars (300+ VRM), Sketchfab (Creative Commons, jeton gratuit pour télécharger) et Poly Pizza (clé gratuite). Licence affichée sur chaque modèle, filtres CC0 / usage commercial / animés. « Utiliser » : téléchargé, gardé sur ce PC et branché sur l'IA."],
    ["⤓", "VRoid Hub, Booth, Quaternius…", "Clique sur un de ces sites dans le marketplace : l'app surveille ton dossier Téléchargements et te propose le modèle dès qu'il arrive."],
    ["🎬", "Modèles animés", "Les modèles GLB avec animation (idle) la jouent en boucle, la tête suit quand même la souris. Sans formes de bouche, c'est la mâchoire qui parle (ou la tête qui hoche). Cadrage automatique quelle que soit l'échelle du modèle."],
    ["👀", "Il te regarde écrire", "Quand tu tapes un message, l'avatar regarde la zone de saisie."],
    ["🧍", "Vrais modèles 3D (VRoid, VRM, GLB)", "Avatar 3D → onglet « Modèles 3D » : catalogue gratuit intégré (300+ modèles Open Source Avatars, licences affichées), import d'un .vrm / .glb (glisser-déposer), lien direct ou Ready Player Me, « Chercher dans mes téléchargements » après un téléchargement sur VRoid Hub ou Booth. Le modèle s'adapte tout seul : lèvres qui suivent la voix (A I U E O), clignements, tête et yeux qui suivent la souris, émotions, bras baissés."],
    ["☺", "Mode IA 3D", "Bouton visage en haut : un avatar 3D qui te suit des yeux, cligne, respire, réfléchit quand l'IA réfléchit et bouge les lèvres quand elle parle. 15 personnages tout prêts et un catalogue complet : 8 types (humain, robot, chat, renard, alien, fantôme, ours, lapin), peau, visage, yeux, sourcils, nez, lèvres, 16 coiffures, barbes, 12 tenues, 22 accessoires, expressions, fonds, lumières, rendu dessin animé. Clic droit sur le bouton pour le personnaliser."],
    ["🔊", "Studio voix", "Choisis la voix, la vitesse, la hauteur, le volume, les pauses, une voix anglaise pour l'anglais, des prononciations sur mesure et des préréglages. « Fais dire ceci à l'IA » : tu entends le résultat sans quitter la page."],
    ["✉", "L'IA gère tes e-mails", "Assistants → E-mail : connecte ta boîte (mot de passe d'application, chiffré). Elle lit, trie, résume, répond, transfère, fait des brouillons, range et met à la corbeille."],
    ["★", "Assistants : un modèle par domaine", "E-mail, code, recherche, VM, musique, fichiers, écriture, calcul, images, routines : chacun peut avoir son modèle, ses consignes et ses actions en un clic."],
    ["⏻", "Fermer la fenêtre arrête tout", "Fermer l'IA arrête aussi les programmes, la VM, le modèle, Ollama et Docker (réglable dans Réglages → Interface)."],
    ["●", "Statistiques de la session", "Depuis le lancement : réponses, tokens, vitesse, outils, modèles utilisés, tes messages, et des records (plus longue réponse, plus rapide, plus grosse journée…)."],
    ["⚔", "Arène encore mieux", "Chronomètre et compteur de tokens en direct, badges « plus rapide », barres de vitesse, couronne du gagnant, copier ou agrandir une réponse, vote au clavier (1 à 4, 0 = égalité)."],
    ["≋", "Activité déplaçable", "Le panneau Activité se met à gauche, à droite ou en fenêtre flottante que tu glisses où tu veux, et sa largeur se règle à la souris. Un clic sur une ligne déplie le résultat complet ; il ne te ramène plus en bas quand tu lis plus haut."],
    ["💭", "La réflexion s'affiche toujours", "Même avec les modèles « abliterated » qui écrivent leur réflexion entre balises <think>, et en mode Ultra. La molette défile enfin partout dans l'Activité."],
    ["🎵", "Spotify se reconnecte tout seul", "La connexion est gardée (chiffrée) dans ton dossier utilisateur : elle survit aux mises à jour. Si Spotify la coupe, elle se refait au premier clic."],
    ["⚔", "Arène redessinée", "Cartes de modèles avec logo, taille et place en mémoire, sélecteur avec recherche, podium de ton classement et dernier duel en un clic."],
    ["▤", "Statistiques en sections", "Vue d'ensemble, Activité, Modèles, Outils, Apprentissage : courbes, carte des heures, anneaux de réussite, logos."],
    ["🏆", "Défis en direct", "Tu vois l'IA résoudre chaque défi (étapes, réflexion, réponse), la raison de chaque échec, et un contrôle qui vérifie qu'Ollama répond avant de lancer."],
    ["▶", "Canvas : « Modifier » par l'IA", "Décris le changement, l'IA renvoie la nouvelle version qui s'ouvre toute seule. « ★ Garder » et « Mes canvas » pour retrouver tes créations."],
    ["✈", "Mode hors connexion", "Bouton avion en haut : plus rien ne sort sur internet, les modèles en ligne sont remplacés par ton modèle local."],
    ["🌐", "Navigateur et VM mieux utilisés", "Pour une demande sur un site, l'IA choisit entre recherche, navigateur IA (browser-use) et navigateur de sa VM (comptes, clés). Le bureau de l'IA s'ouvre tout seul quand elle y travaille."],
    ["⚙", "Plus de réglages d'interface", "Taille du texte, largeur de la conversation, coins, côté de tes messages, police (Réglages → Interface)."],
    ["🔑", "Clés API en un geste", "Dans la fiche d'un fournisseur : « Coller et tester » lit ton presse-papiers, reconnaît la clé et le fournisseur, l'enregistre chiffrée et la teste. Ou bien donne un e-mail et un mot de passe : l'IA crée le compte dans sa VM et récupère la clé sans jamais la voir (tu gères les CAPTCHA et codes)."],
    ["⚔", "Arène des modèles 2.0", "2 à 4 modèles, à l'aveugle, logos, vote avec classement Elo, un juge IA qui note chaque réponse, et l'historique des duels à rejouer."],
    ["⧉", "Outils depuis GitHub", "Extensions → Plugins : colle l'adresse de n'importe quel projet, ou cherche par mots-clés. L'IA lit le projet et écrit l'outil, tu le relis, tu le testes dans la sandbox, il est ajouté."],
    ["🖥", "Bureau de l'IA à côté du chat", "Un bouton en haut ouvre la VM en direct dans un panneau : démarrer, applications en un clic, barre d'adresse pour son navigateur, plein écran. « Regarder en direct » l'ouvre aussi."],
    ["◎", "Logos des modèles", "Plus de familles reconnues (Nemotron, Grok, Hunyuan, InternLM, Yi…), une couleur par famille quand l'image manque, et les logos dans les listes API."],
    ["🎨", "Nouveaux fonds", "Lucioles, Anneau 3D, Dunes, Cristaux, et 5 thèmes assortis (dont « Noir et lucioles »)."],
    ["⚙", "L'IA parle mieux à ses outils", "Elle comprend tous les formats d'appel (Qwen, OpenAI…), lance jusqu'à 4 outils d'un coup, reçoit des résultats nets (OK / ÉCHEC, durée) et corrige seule un mauvais nom d'argument."],
    ["▢", "« Fais … sur la VM »", "Elle détecte la demande, connaît l'état de la VM, la démarre seule et suit une méthode sûre. Un bouton « Regarder en direct » apparaît dans la conversation."],
    ["◎", "Choix du modèle parfait", "Le menu du modèle juge chaque modèle selon la mémoire LIBRE en ce moment (carte + RAM), affiche les logos, le meilleur par usage, et propose un modèle à installer s'il fait mieux."],
    ["🔓", "Modèles API non censurés", "Tri « non censurés d'abord », filtre, et une vue « Tous les modèles » qui réunit tous tes fournisseurs connectés."],
    ["▤", "Statistiques complètes", "Outils (réussite, durée), temps de réponse, satisfaction 👍/👎, apprentissage, local / en ligne, export CSV."],
    ["▭", "Barre de saisie repensée", "Une seule ligne, rangée : « + » pour joindre un fichier ou réutiliser un message, puis mode · modèle · Réflexion · Plan, et à droite la mémoire, la dictée, le vocal et l'envoi. Les libellés se replient en icônes quand la place manque."],
    ["✨", "Thèmes créés par l'IA", "Thèmes → « Créer avec l'IA » : décris une ambiance, elle conçoit le thème complet (couleurs, fond animé, matière). Les contrastes illisibles sont corrigés."],
    ["🖼", "Ton fond d'écran", "Une image OU une vidéo en fond, en pleine qualité, avec flou et assombrissement. « Adapter les couleurs » calcule un thème assorti à ton image."],
    ["☰", "Plan en direct", "Pour une tâche en plusieurs étapes, l'IA affiche son plan dans la conversation et le coche au fur et à mesure."],
    ["◔", "Jauge de mémoire", "Un anneau dans la barre de saisie montre combien de la mémoire de travail du modèle est utilisée."],
    ["🎧", "Conversation vocale", "Bouton « Vocal » : tu parles, ta phrase part toute seule, la réponse est lue, puis elle t'écoute à nouveau."],
    ["🏋", "Entraînement automatique", "Option : quand tu ne l'utilises pas depuis 30 min, elle s'entraîne sur ses défis et apprend de ses erreurs."],
    ["🏆", "Défis", "30 exercices vérifiés automatiquement (code testé, maths, logique, dates, français). Quand l'IA rate, elle en tire une leçon et retente. Niveau, XP, et tes propres défis. Labo → Défis."],
    ["🧠", "Elle apprend vraiment", "Quand tu la corriges ou notes une réponse 👎, elle en tire une leçon qu'elle applique ensuite. Toutes ses leçons sont dans Mémoire, modifiables."],
    ["▣", "Projets", "Des espaces de travail : conversations regroupées, consignes propres à chaque projet, dossier dédié. Puces au-dessus des conversations."],
    ["↳", "Propositions de suite", "Sous chaque réponse, 2 ou 3 relances en un clic."],
    ["∑", "Une IA plus fiable", "Nouveaux outils exacts : calculs, conversions d'unités, taux de change du jour, météo, heure dans le monde, dates, Wikipédia. Elle ne tourne plus en boucle et termine toujours par une vraie réponse."],
    ["◉", "Intelligence réglable", "Réglages → Intelligence de l'IA : personnalité, langue, émojis, confirmation avant d'agir, mémoire, sources, persévérance, top-p, top-k, min-p, graine."],
    ["▶", "Canvas", "Le code HTML d'une réponse s'exécute en direct, modifiable, en taille bureau, tablette ou mobile. Bouton « ▶ Aperçu » sur le code, ou Labo → Canvas."],
    ["⚔", "Arène des modèles", "La même question à deux modèles côte à côte, à l'aveugle si tu veux, avec leur vitesse réelle et un classement par tes votes."],
    ["✎", "Modifier un message", "Survole un de tes messages : modifie-le et la conversation repart de là. Copier en un clic."],
    ["🔊", "Lecture à voix haute", "Chaque réponse peut être lue par une voix française de Windows, ou automatiquement (Réglages → Interface)."],
    ["⌕", "Recherche dans les messages", "La recherche de la barre latérale fouille aussi le texte de toutes tes conversations."],
    ["▤", "Statistiques", "Ton activité, tes modèles préférés et leur vitesse (Labo → Statistiques)."],
    ["◐", "Thèmes", "6 nouveaux fonds animés, 12 palettes célèbres (Dracula, Nord, Catppuccin, Tokyo Night…), « Surprends-moi » et le thème selon l'heure."],
    ["⚙", "Interface à ton goût", "Ctrl+Entrée pour envoyer, sons doux, halo sous la souris, densité, mode zen (Ctrl+Maj+Z)."],
  ];
  function showNews(force) {
    fetch("/health").then(r => r.json()).then(d => {
      const v = d.version || "";
      let seen = ""; try { seen = localStorage.getItem("newsSeen") || ""; } catch (_) {}
      if (!force && (!v || seen === v)) return;
      if (!force && !seen) { try { localStorage.setItem("newsSeen", v); } catch (_) {} return; }   // premier lancement : la visite guidée suffit
      const m = el("div", "news-modal");
      m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-label", "Nouveautés");
      const box = el("div", "news-box");
      const head = el("header", "news-head");
      head.append(el("h2", "", "Nouveautés"), el("span", "news-v", "Version " + (d.release || v)));
      const grid = el("div", "news-grid");
      const groups = [];
      NEWS.forEach(n => { if (typeof n === "string") groups.push([n]); else if (groups.length) groups[groups.length - 1].push(n); });
      let shown = 0;
      const more = el("button", "ghost news-more", "Versions précédentes"); more.type = "button";
      const next = () => {
        const g = groups[shown++]; if (!g) return;
        if (shown > 1) grid.appendChild(el("h3", "news-sep", "Version " + g[0]));
        // Le groupe « 1.1 » contient aussi tout l'historique d'avant la publication : ses 12 premières lignes suffisent
        g.slice(1, 13).forEach(([i, t, d2], k) => {
          const c = el("article", "news-item"); c.style.animationDelay = (k * 45) + "ms";
          c.append(el("span", "news-ic", i), el("h3", "", t), el("p", "", d2)); grid.appendChild(c);
        });
        more.hidden = shown >= groups.length;
      };
      next();
      more.addEventListener("click", () => { const y = grid.scrollHeight; next(); grid.scrollTo({ top: y - 8, behavior: "smooth" }); });
      const ok = el("button", "", "C'est parti"); ok.type = "button";
      const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
      document.addEventListener("keydown", onKey, true);
      const close = () => { document.removeEventListener("keydown", onKey, true); m.remove(); try { localStorage.setItem("newsSeen", v); } catch (_) {} };
      ok.addEventListener("click", close);
      m.addEventListener("mousedown", (e) => { if (e.target === m) close(); });
      const foot = el("footer", "news-foot"); foot.append(more, ok);
      box.append(head, grid, foot);
      m.appendChild(box);
      document.body.appendChild(m);
      ok.focus({ preventScroll: true });
    }).catch(() => {});
  }
  window.showNews = showNews;

  window.EXTRA_COMMANDS = (window.EXTRA_COMMANDS || []).concat([
    { group: "Apparence", icon: "◌", label: "Mode zen (cacher les panneaux)", keys: "Ctrl Maj Z", run: toggleZen },
    { group: "Apparence", icon: "✦", label: "Nouveautés de la version", run: () => showNews(true) },
    { group: "Apparence", icon: "⚙", label: "Préférences d'interface", run: () => { document.querySelector('.rail-btn[data-tab="settings"]')?.click(); setTimeout(() => document.querySelector(".ui-prefs")?.scrollIntoView({ behavior: "smooth" }), 120); } },
  ]);

  apply();
  buildSettings();
  setTimeout(() => showNews(false), 2500);
})();
