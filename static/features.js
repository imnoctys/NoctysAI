// ===================================================================================
// Modes de réponse, passage de main, palette de commandes, thèmes, modèles de messages,
// raccourcis clavier, applications de la VM, règles de l'IA.
// ===================================================================================

function fold(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}
function store(key, value) { try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch (_) { return null; } }

// ---------- Modes : Rapide / Auto / Ultra ----------
const MODE_LABELS = { rapide: "⚡ Rapide", auto: "◐ Auto", ultra: "✦ Ultra" };
let chatMode = null;
try { chatMode = sessionStorage.getItem("chatMode"); } catch (_) {}

const modeSwitch = document.getElementById("mode-switch");
const modeIndicator = el("span", "mode-indicator");
modeSwitch.prepend(modeIndicator);
function placeIndicator(animate) {
  const b = modeSwitch.querySelector(`button[data-mode="${chatMode}"]`);
  if (!b || !b.offsetWidth) return;
  modeIndicator.style.left = b.offsetLeft + "px";
  modeIndicator.style.width = b.offsetWidth + "px";
  if (animate) { modeIndicator.classList.remove("flip"); void modeIndicator.offsetWidth; modeIndicator.classList.add("flip"); }
}
window.addEventListener("resize", () => placeIndicator(false));
function setMode(mode, silent) {
  if (!MODE_LABELS[mode]) return;
  chatMode = mode;
  try { sessionStorage.setItem("chatMode", mode); } catch (_) {}
  document.querySelectorAll("#mode-switch button").forEach(b => b.classList.toggle("active", b.dataset.mode === mode));
  document.getElementById("mode-switch").dataset.mode = mode;
  requestAnimationFrame(() => placeIndicator(!silent));
  if (!silent) toast(`Mode ${MODE_LABELS[mode]}`);
}
window.currentMode = () => chatMode || "auto";
document.querySelectorAll("#mode-switch button").forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));
fetch("/settings").then(r => r.json()).then(d => {
  if (!chatMode) setMode((d.values || {})["chat.default_mode"] || "auto", true);
  else setMode(chatMode, true);
}).catch(() => setMode(chatMode || "auto", true));

// ---------- Zone de message qui grandit avec le texte ----------
const composerInput = document.getElementById("input");
function autoGrow() {
  composerInput.style.height = "auto";
  composerInput.style.height = Math.min(composerInput.scrollHeight, window.innerHeight * 0.35) + "px";
}
composerInput.addEventListener("input", autoGrow);
autoGrow();

// ---------- Événements supplémentaires du serveur ----------
const actionCards = {};

function renderUserAction(action) {
  if (actionCards[action.id]) return;
  if (typeof clearEmptyState === "function") clearEmptyState();
  // Une simple autorisation (regarder l'écran, envoyer un e-mail, agir sur un service branché) ou une étape à faire toi-même (CAPTCHA, code reçu…)
  const K = { screen: { titre: "L'IA veut regarder ton écran", autre: "Toujours autoriser", oui: "Autoriser", fait: "Autorisé" },
    envoi: { titre: "Envoyer cet e-mail ?", non: "Ne pas envoyer", oui: "Envoyer", fait: "Validé" },
    service: { titre: "Laisser l'IA agir sur ce service ?", autre: "Autoriser jusqu'à la fermeture", oui: "Autoriser", fait: "Autorisé" } }[action.kind];
  const k = K || { titre: "À toi de jouer", autre: "Ouvrir la VM", oui: "C'est fait, continue ✓", fait: "Fait" };
  const card = el("div", "action-card");
  card.appendChild(el("div", "action-title", action.title || k.titre));
  card.appendChild(el("div", "action-msg", action.message));
  const answer = el("textarea", "action-answer");
  answer.rows = 2;
  answer.placeholder = "Réponse pour l'IA (facultatif) : un code reçu, une précision…";
  if (!K) card.appendChild(answer);
  const row = el("div", "action-row");
  const vm = el("button", "btn-secondary btn-sm", k.autre || "");
  vm.hidden = !k.autre;
  vm.addEventListener("click", async () => {
    if (!K) return document.querySelector('.rail-btn[data-tab="vm"]').click();
    if (action.kind === "service") answer.value = "toujours";
    else await fetch("/companion/settings", { method: "POST", headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: JSON.stringify({ key: "actions.screen", value: "libre" }) });
    reply(false);
  });
  const done = el("button", "btn-sm", k.oui);
  const refuse = el("button", "btn-danger-ghost btn-sm", k.non || "Refuser");
  async function reply(cancelled) {
    done.disabled = refuse.disabled = true;
    const r = await (await fetch(`/user-actions/${action.id}`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Agent-UI": "1" },
      body: JSON.stringify({ text: answer.value, cancelled }),
    })).json();
    toast(r.result, r.ok ? "success" : "");
    markActionDone(action.id, cancelled ? "Refusé" : k.fait);
  }
  done.addEventListener("click", () => reply(false));
  refuse.addEventListener("click", () => reply(true));
  answer.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) reply(false); });
  row.append(vm, el("span", "spacer"), refuse, done);
  card.appendChild(row);
  chat.appendChild(card);
  toBottom(true);
  actionCards[action.id] = card;
  if (typeof notify === "function") notify("L'IA a besoin de toi", action.message.slice(0, 140));
}

function markActionDone(id, label) {
  const card = actionCards[id];
  if (!card || card.classList.contains("done")) return;
  card.classList.add("done");
  card.querySelectorAll("button, textarea").forEach(x => { x.disabled = true; });
  card.querySelector(".action-title").textContent = `✓ ${label || "Terminé"}`;
}

window.handleExtraEvent = (msg) => {
  if (msg.type === "user_action") { renderUserAction(msg.payload); return true; }
  if (msg.type === "user_action_done") { markActionDone(msg.payload.id); return true; }
  if (msg.type === "mode") {
    const p = msg.payload || {};
    if (typeof addActivity === "function")
      addActivity(`Mode ${MODE_LABELS[p.mode] || p.mode}`, p.think ? "réflexion activée" : "réponse directe");
    return true;
  }
  return false;
};
fetch("/user-actions").then(r => r.json()).then(list => (list || []).forEach(renderUserAction)).catch(() => {});

// ---------- Thèmes ----------
const THEMES = [
  { id: "noir", name: "Noir", tone: "dark", bg: "constellation", c: ["#040406", "#0c0c10", "#8f7dff", "#f1f1f4"], fx: ["#6d5cff", "#1fb6ff", "#c04cff"] },
  { id: "nebuleuse", name: "Nébuleuse", tone: "dark", bg: "nebuleuse", c: ["#05040b", "#0d0b17", "#c084fc", "#f1ecff"], fx: ["#ff4fd8", "#7c5cff", "#38bdf8"] },
  { id: "galaxie", name: "Galaxie", tone: "dark", bg: "galaxie", c: ["#03040a", "#0a0c18", "#8ab4ff", "#eef1ff"], fx: ["#6d7bff", "#c06cff", "#ffd27a"] },
  { id: "hyperespace", name: "Hyperespace", tone: "dark", bg: "hyperespace", c: ["#020308", "#090b14", "#4cc9ff", "#eaf4ff"], fx: ["#4cc9ff", "#7a5cff", "#e8f6ff"] },
  { id: "boreale", name: "Aurore boréale", tone: "dark", bg: "boreale", c: ["#02070a", "#08121a", "#34f5c5", "#e6fbf6"], fx: ["#34f5c5", "#3b82f6", "#a855f7"] },
  { id: "plasma", name: "Plasma", tone: "dark", bg: "ondes", c: ["#070307", "#120812", "#ff3cac", "#ffeefa"], fx: ["#ff3cac", "#2b86c5", "#ffb347"] },
  { id: "volcan", name: "Volcan", tone: "dark", bg: "particules", c: ["#080302", "#140806", "#ff6b2b", "#fff0e8"], fx: ["#ff3d00", "#ffb000", "#ff6b8b"] },
  { id: "abysses", name: "Abysses", tone: "dark", bg: "particules", c: ["#01060a", "#06121a", "#00e5ff", "#e4f8ff"], fx: ["#00e5ff", "#00ffa3", "#3d7bff"] },
  { id: "retro", name: "Rétro 84", tone: "dark", bg: "grille", c: ["#07020f", "#120720", "#ff2ec4", "#ffe9ff"], fx: ["#ff2ec4", "#00e1ff", "#ffcc00"] },
  { id: "toxique", name: "Toxique", tone: "dark", bg: "ondes", c: ["#030703", "#081108", "#9dff00", "#f0ffe8"], fx: ["#9dff00", "#00ffb3", "#f5ff3a"] },
  { id: "prisme", name: "Prisme", tone: "dark", bg: "nebuleuse", c: ["#050505", "#0c0c0e", "#ff6ad5", "#f5f5f7"], fx: ["#ff5f6d", "#4facfe", "#b7ff5a"] },
  { id: "eclipse", name: "Éclipse", tone: "dark", bg: "galaxie", c: ["#050403", "#0f0c09", "#ffc857", "#fff6e6"], fx: ["#ffc857", "#ff6b35", "#fff1c1"] },
  { id: "obsidienne", name: "Obsidienne", tone: "dark", bg: "constellation", premium: true, c: ["#000000", "#09090b", "#e4e4e7", "#f4f4f5"], fx: ["#d4d4d8", "#71717a", "#fafafa"] },
  { id: "cyberpunk", name: "Cyberpunk", tone: "dark", bg: "tunnel", premium: true, c: ["#06060a", "#0e0e16", "#fcee0a", "#f7f7ea"], fx: ["#fcee0a", "#00f0ff", "#ff2a6d"] },
  { id: "amethyste", name: "Améthyste", tone: "dark", bg: "nebuleuse", premium: true, c: ["#07040f", "#100a1d", "#b46cff", "#f3ecff"], fx: ["#b46cff", "#ff6bd6", "#22d3ee"] },
  { id: "sakura-nuit", name: "Sakura de nuit", tone: "dark", bg: "particules", premium: true, c: ["#0b0509", "#160a12", "#ff7eb6", "#ffeef5"], fx: ["#ff7eb6", "#ffd1e3", "#a78bfa"] },
  { id: "ocean-profond", name: "Océan profond", tone: "dark", bg: "vagues", premium: true, c: ["#010812", "#06111f", "#38bdf8", "#e6f4ff"], fx: ["#0ea5e9", "#22d3ee", "#6366f1"] },
  { id: "emeraude", name: "Émeraude", tone: "dark", bg: "aurore", premium: true, c: ["#020a07", "#07140f", "#34d399", "#e8fbf2"], fx: ["#10b981", "#a3e635", "#22d3ee"] },
  { id: "crepuscule", name: "Crépuscule", tone: "dark", bg: "ondes", premium: true, c: ["#0c0507", "#180a0e", "#ff7a59", "#fff0ec"], fx: ["#ff4e50", "#f9d423", "#c471ed"] },
  { id: "glace", name: "Glace", tone: "dark", bg: "boreale", premium: true, c: ["#03070c", "#091119", "#a5f3fc", "#eefaff"], fx: ["#67e8f9", "#e0f2fe", "#818cf8"] },
  { id: "ecarlate", name: "Écarlate", tone: "dark", bg: "hyperespace", premium: true, c: ["#070203", "#120507", "#ff2d55", "#ffeef0"], fx: ["#ff2d55", "#ff8a00", "#ff4d8d"] },
  { id: "monarque", name: "Monarque", tone: "dark", bg: "galaxie", premium: true, c: ["#05040a", "#0d0b16", "#f5c451", "#fbf6ea"], fx: ["#f5c451", "#a855f7", "#f472b6"] },
  { id: "vapeur", name: "Vaporwave", tone: "dark", bg: "grille", premium: true, c: ["#0b0716", "#150d26", "#ff71ce", "#fdf0ff"], fx: ["#ff71ce", "#01cdfe", "#05ffa1"] },
  { id: "terminal", name: "Terminal", tone: "dark", bg: "tunnel", premium: true, c: ["#000400", "#020b04", "#00ff9c", "#d8ffe4"], fx: ["#00ff9c", "#00b3ff", "#39ff14"] },
  { id: "vampire", name: "Vampire", tone: "dark", bg: "nebuleuse", premium: true, c: ["#0b0810", "#15111d", "#ff79c6", "#f8f8f2"], fx: ["#bd93f9", "#ff79c6", "#50fa7b"] },
  { id: "holo", name: "Holographique", tone: "dark", bg: "boreale", premium: true, c: ["#05050a", "#0c0c14", "#9be7ff", "#f4f6ff"], fx: ["#ff9de6", "#9be7ff", "#c8ff9b"] },
  { id: "lave", name: "Lave", tone: "dark", bg: "tunnel", premium: true, c: ["#0a0302", "#160806", "#ff5722", "#fff1ea"], fx: ["#ff5722", "#ffb300", "#ff1744"] },
  { id: "nuit-polaire", name: "Nuit polaire", tone: "dark", bg: "boreale", premium: true, c: ["#030914", "#081224", "#5eead4", "#e6f6ff"], fx: ["#5eead4", "#60a5fa", "#a78bfa"] },
  { id: "quasar", name: "Quasar", tone: "dark", bg: "spirale", premium: true, isNew: true, c: ["#03030a", "#0a0a18", "#7df9ff", "#eefcff"], fx: ["#7df9ff", "#b388ff", "#ffffff"] },
  { id: "trou-noir", name: "Trou noir", tone: "dark", bg: "vortex", premium: true, isNew: true, c: ["#000000", "#07060a", "#ff9e3d", "#f6efe6"], fx: ["#ff9e3d", "#ff4d00", "#ffd9a8"] },
  { id: "pulsar", name: "Pulsar", tone: "dark", bg: "orbites", premium: true, isNew: true, c: ["#04030c", "#0c0a1c", "#5ef1ff", "#ecfbff"], fx: ["#5ef1ff", "#ff5ef1", "#7a7aff"] },
  { id: "comete", name: "Comète", tone: "dark", bg: "voielactee", premium: true, isNew: true, c: ["#02040a", "#080c18", "#9fd3ff", "#eef6ff"], fx: ["#9fd3ff", "#ffffff", "#a78bfa"] },
  { id: "saturne", name: "Anneaux de Saturne", tone: "dark", bg: "anneau", premium: true, isNew: true, c: ["#07050a", "#110d16", "#e8c38a", "#fbf3e6"], fx: ["#e8c38a", "#c9a0ff", "#ffe7b8"] },
  { id: "foret-brume", name: "Forêt brumeuse", tone: "dark", bg: "fumee", premium: true, isNew: true, c: ["#050a08", "#0b1511", "#7fd6a6", "#e8f5ee"], fx: ["#7fd6a6", "#a7c4b5", "#4fb38a"] },
  { id: "bioluminescence", name: "Jungle bioluminescente", tone: "dark", bg: "plancton", premium: true, isNew: true, c: ["#020807", "#06120f", "#2bffcf", "#e4fff8"], fx: ["#2bffcf", "#4d7cff", "#b8ff3c"] },
  { id: "marais", name: "Marais", tone: "dark", bg: "lucioles", premium: true, isNew: true, c: ["#060805", "#0d110b", "#c6e66b", "#eef3e2"], fx: ["#c6e66b", "#ffd866", "#5fbf8f"] },
  { id: "cerisiers-lune", name: "Cerisiers sous la lune", tone: "dark", bg: "sakura", premium: true, isNew: true, c: ["#0a0610", "#140c1c", "#ffa6c9", "#fff0f6"], fx: ["#ffa6c9", "#ffd6e8", "#b4a6ff"] },
  { id: "desert-nuit", name: "Désert nocturne", tone: "dark", bg: "dunes", premium: true, isNew: true, c: ["#0a0706", "#15100c", "#f2a65a", "#fbefe4"], fx: ["#f2a65a", "#7c6cff", "#ffd29a"] },
  { id: "tokyo-pluie", name: "Tokyo sous la pluie", tone: "dark", bg: "vitre", premium: true, isNew: true, c: ["#04050b", "#0b0d18", "#ff3d8b", "#eef0ff"], fx: ["#ff3d8b", "#00d0ff", "#ffb300"] },
  { id: "paris-minuit", name: "Paris minuit", tone: "dark", bg: "ville", premium: true, isNew: true, c: ["#05060d", "#0c0f1c", "#f6c560", "#f3f1ea"], fx: ["#f6c560", "#7aa2ff", "#ff8a65"] },
  { id: "shibuya", name: "Néon Shibuya", tone: "dark", bg: "glitch", premium: true, isNew: true, c: ["#06030b", "#100818", "#ff2bd6", "#ffeefe"], fx: ["#ff2bd6", "#2bf0ff", "#fff25c"] },
  { id: "metro", name: "Métro", tone: "dark", bg: "circuit", premium: true, isNew: true, c: ["#07080a", "#0f1114", "#ffcc33", "#eceff2"], fx: ["#ffcc33", "#3fa9ff", "#ff5c5c"] },
  { id: "toits", name: "Sur les toits", tone: "dark", bg: "eclairs", premium: true, isNew: true, c: ["#05070c", "#0c1018", "#8fb4ff", "#e9efff"], fx: ["#8fb4ff", "#c3a6ff", "#ffffff"] },
  { id: "carbone", name: "Carbone", tone: "dark", bg: "matrice", premium: true, isNew: true, c: ["#060606", "#0f0f10", "#9aa4b2", "#eceef1"], fx: ["#9aa4b2", "#5e6b7d", "#dfe6ef"] },
  { id: "cuivre", name: "Cuivre", tone: "dark", bg: "poussiere", premium: true, isNew: true, c: ["#0a0605", "#150d0a", "#e08a4f", "#fbeee6"], fx: ["#e08a4f", "#ffbf80", "#b85c38"] },
  { id: "encre", name: "Encre", tone: "dark", bg: "fumee", premium: true, isNew: true, c: ["#04050a", "#0a0c14", "#6d8bff", "#e8ecff"], fx: ["#6d8bff", "#3a4bb3", "#a3b4ff"] },
  { id: "velours", name: "Velours", tone: "dark", bg: "ruban", premium: true, isNew: true, c: ["#0b0408", "#160a10", "#d6457a", "#fdecf2"], fx: ["#d6457a", "#8e2a59", "#ff9ec2"] },
  { id: "marbre-noir", name: "Marbre noir", tone: "dark", bg: "ruban", premium: true, isNew: true, c: ["#08080a", "#121216", "#d9d4c7", "#f2f0ea"], fx: ["#d9d4c7", "#8c8577", "#ffffff"] },
  { id: "lofi", name: "Lo-fi", tone: "dark", bg: "vitre", premium: true, isNew: true, c: ["#0b0910", "#15121c", "#f0a6ca", "#f5eef8"], fx: ["#f0a6ca", "#9fd8cb", "#c8b6ff"] },
  { id: "synthwave-soleil", name: "Coucher synthwave", tone: "dark", bg: "synthsun", premium: true, isNew: true, c: ["#0a0414", "#160a24", "#ff5fa2", "#ffeaf6"], fx: ["#ff5fa2", "#ffb36b", "#7b5cff"] },
  { id: "cafe-nuit", name: "Café de nuit", tone: "dark", bg: "poussiere", premium: true, isNew: true, c: ["#0b0806", "#16110c", "#d9a066", "#f6ede3"], fx: ["#d9a066", "#8f5e3b", "#ffd9a8"] },
  { id: "studio", name: "Studio", tone: "dark", bg: "matrice", premium: true, isNew: true, c: ["#05060a", "#0d0f15", "#46e0a0", "#e9f6f0"], fx: ["#46e0a0", "#3fa9ff", "#e046a0"] },
  { id: "salle-arcade", name: "Salle d'arcade", tone: "dark", bg: "synthsun", premium: true, isNew: true, c: ["#04020a", "#0d0716", "#39ff88", "#eafff2"], fx: ["#39ff88", "#ff3cac", "#ffd23f"] },
  { id: "abysse-meduses", name: "Méduses des abysses", tone: "dark", bg: "meduses", premium: true, isNew: true, c: ["#01050c", "#06101c", "#57c7ff", "#e6f6ff"], fx: ["#57c7ff", "#c77dff", "#6affd5"] },
  { id: "bulles-ocean", name: "Lagon", tone: "dark", bg: "bulles", premium: true, isNew: true, c: ["#02080b", "#071419", "#3ee0d0", "#e6fbf8"], fx: ["#3ee0d0", "#58a6ff", "#b0ffea"] },
  { id: "horloge-celeste", name: "Horloge céleste", tone: "dark", bg: "horloge", premium: true, isNew: true, c: ["#05050c", "#0c0c18", "#c9b6ff", "#f1edff"], fx: ["#c9b6ff", "#7de2ff", "#ffd27a"] },
  { id: "halloween", name: "Halloween", tone: "dark", bg: "lucioles", premium: true, isNew: true, c: ["#070405", "#130a0b", "#ff7a1a", "#fff0e6"], fx: ["#ff7a1a", "#9d4dff", "#c6ff3a"] },
  { id: "noel-nuit", name: "Noël de nuit", tone: "dark", bg: "neige", premium: true, isNew: true, c: ["#04070a", "#0a121a", "#ff4f5e", "#eef6f4"], fx: ["#ff4f5e", "#3ddc84", "#ffd700"] },
  { id: "nouvel-an", name: "Nouvel an", tone: "dark", bg: "feux", premium: true, isNew: true, c: ["#04030a", "#0c0a18", "#ffd35c", "#fff8e6"], fx: ["#ffd35c", "#ff5ca8", "#5cc8ff"] },
  { id: "solstice", name: "Solstice", tone: "dark", bg: "boreale", premium: true, isNew: true, c: ["#030608", "#0a1218", "#ffb35c", "#fff4e6"], fx: ["#ffb35c", "#5cffc8", "#a07bff"] },
  { id: "saphir", name: "Saphir", tone: "dark", bg: "spirale", premium: true, isNew: true, c: ["#020511", "#081030", "#4f7dff", "#eaf0ff"], fx: ["#4f7dff", "#7de2ff", "#b28cff"] },
  { id: "topaze", name: "Topaze", tone: "dark", bg: "poussiere", premium: true, isNew: true, c: ["#0a0703", "#17110a", "#ffb547", "#fff5e6"], fx: ["#ffb547", "#ff7a3d", "#ffe3a8"] },
  { id: "jade", name: "Jade", tone: "dark", bg: "fumee", premium: true, isNew: true, c: ["#020a07", "#08170f", "#3fd18f", "#e6fbf0"], fx: ["#3fd18f", "#9fe870", "#2bb5a0"] },
  { id: "onyx", name: "Onyx", tone: "dark", bg: "matrice", premium: true, isNew: true, c: ["#000000", "#0a0a0a", "#c7c7c7", "#f2f2f2"], fx: ["#c7c7c7", "#6e6e6e", "#ffffff"] },
  { id: "opale", name: "Opale", tone: "dark", bg: "bulles", premium: true, isNew: true, c: ["#06060c", "#0f0f1a", "#a3e3ff", "#f3f7ff"], fx: ["#ff9de6", "#a3e3ff", "#c8ff9b"] },
  { id: "supernova", name: "Supernova", tone: "dark", bg: "feux", premium: true, isNew: true, c: ["#06020a", "#120616", "#ff4fa3", "#ffeef7"], fx: ["#ff4fa3", "#ffd23f", "#6c5cff"] },
  { id: "orion", name: "Orion", tone: "dark", bg: "voielactee", premium: true, isNew: true, c: ["#020309", "#090c19", "#7f9cff", "#eef1ff"], fx: ["#7f9cff", "#ff7ad9", "#7de2ff"] },
  { id: "forge", name: "Forge", tone: "dark", bg: "lave", premium: true, isNew: true, c: ["#0b0503", "#170a06", "#ff6a1a", "#fff0e6"], fx: ["#ff6a1a", "#ffb21a", "#ff2d2d"] },
  { id: "bibliotheque", name: "Bibliothèque", tone: "dark", bg: "poussiere", premium: true, isNew: true, c: ["#0b0806", "#17120d", "#c99a5b", "#f3ebe0"], fx: ["#c99a5b", "#8a5a35", "#f0d2a0"] },
  { id: "cyber-samourai", name: "Cyber samouraï", tone: "dark", bg: "glitch", premium: true, isNew: true, c: ["#070308", "#120714", "#ff2a4d", "#ffeef1"], fx: ["#ff2a4d", "#ffffff", "#00e0ff"] },
  { id: "abysse-rouge", name: "Abysse rouge", tone: "dark", bg: "meduses", premium: true, isNew: true, c: ["#090204", "#16060a", "#ff3d5a", "#ffeef1"], fx: ["#ff3d5a", "#ff8a3d", "#b23dff"] },
  { id: "neon-menthe", name: "Néon menthe", tone: "dark", bg: "circuit", premium: true, isNew: true, c: ["#020806", "#07140f", "#2bffb0", "#e8fff6"], fx: ["#2bffb0", "#2bd9ff", "#d4ff2b"] },
  { id: "brouillard", name: "Brouillard", tone: "dark", bg: "fumee", premium: true, isNew: true, c: ["#08090c", "#111318", "#9fb0c8", "#eef2f8"], fx: ["#9fb0c8", "#6f7f99", "#d6e0ee"] },
  { id: "blizzard", name: "Blizzard", tone: "dark", bg: "neige", premium: true, isNew: true, c: ["#04070c", "#0a111b", "#9ad7ff", "#f0f8ff"], fx: ["#9ad7ff", "#ffffff", "#7fa8ff"] },
  { id: "pleine-lune", name: "Pleine lune", tone: "dark", bg: "etoiles", premium: true, isNew: true, c: ["#03040a", "#0a0c17", "#e7e3c8", "#f6f4ea"], fx: ["#e7e3c8", "#8fa3ff", "#ffffff"] },
  { id: "eclipse-rouge", name: "Éclipse rouge", tone: "dark", bg: "anneau", premium: true, isNew: true, c: ["#060203", "#110508", "#ff4433", "#ffeeea"], fx: ["#ff4433", "#ff9a33", "#ffd4cc"] },
  { id: "aube-boreale", name: "Aube boréale", tone: "dark", bg: "boreale", premium: true, isNew: true, c: ["#02060a", "#081219", "#7cffcb", "#eafff7"], fx: ["#7cffcb", "#ff9ad5", "#7ca8ff"] },
  { id: "hologramme", name: "Hologramme", tone: "dark", bg: "matrice", premium: true, isNew: true, c: ["#03060a", "#09121a", "#5cf2ff", "#ecfdff"], fx: ["#5cf2ff", "#c45cff", "#5cff9d"] },
  { id: "rubis-nuit", name: "Rubis de nuit", tone: "dark", bg: "ruban", premium: true, isNew: true, c: ["#0a0306", "#16070d", "#ff3b7f", "#ffedf4"], fx: ["#ff3b7f", "#ff9b3b", "#ffd1e3"] },
  { id: "grenat", name: "Grenat", tone: "dark", bg: "vortex", premium: true, isNew: true, c: ["#080306", "#13070c", "#d1365e", "#fbeaf0"], fx: ["#d1365e", "#7b2cbf", "#ff8fab"] },
  { id: "sable", name: "Sable doré", tone: "light", bg: "aurore", premium: true, c: ["#f7f1e6", "#fffaf2", "#b7791f", "#2b2216"], fx: ["#d69e2e", "#dd6b20", "#38a169"] },
  { id: "menthe", name: "Menthe givrée", tone: "light", bg: "ondes", premium: true, c: ["#eef8f5", "#fbfffd", "#0f9f7f", "#10241e"], fx: ["#14b8a6", "#22c55e", "#0ea5e9"] },
  { id: "atelier", name: "Atelier", tone: "dark", c: ["#15161b", "#1d1f26", "#ff8a3d", "#ebe8e2"] },
  { id: "minuit", name: "Minuit", tone: "dark", c: ["#0b1020", "#121a2e", "#7aa2ff", "#e6ebff"] },
  { id: "fjord", name: "Fjord", tone: "dark", c: ["#1b2029", "#232a35", "#88c0d0", "#e5e9f0"] },
  { id: "ocean", name: "Océan", tone: "dark", c: ["#0c1a1f", "#11242b", "#2ec4b6", "#e0f1f4"] },
  { id: "foret", name: "Forêt", tone: "dark", c: ["#121a15", "#18231c", "#6fcf7f", "#e4eee6"] },
  { id: "lavande", name: "Lavande", tone: "dark", c: ["#17141f", "#1f1a2b", "#b892ff", "#ece6f7"] },
  { id: "aurore", name: "Aurore", tone: "dark", c: ["#0f1419", "#151c24", "#5eead4", "#e8eef3"] },
  { id: "braise", name: "Braise", tone: "dark", c: ["#140d0c", "#1d1311", "#ff5a36", "#f3e6e2"] },
  { id: "graphite", name: "Graphite", tone: "dark", c: ["#111111", "#191919", "#e6e6e6", "#ededed"] },
  { id: "cosmos", name: "Cosmos", tone: "dark", c: ["#07061a", "#0f0d2a", "#a78bfa", "#ece9ff"] },
  { id: "or", name: "Or noir", tone: "dark", c: ["#0b0a08", "#14120e", "#e6b450", "#f3ecdc"] },
  { id: "neon", name: "Néon", tone: "dark", c: ["#05060c", "#0b0d18", "#22d3ee", "#e8f6ff"] },
  { id: "rubis", name: "Rubis", tone: "dark", c: ["#0d0608", "#170b0f", "#ff4d79", "#f7e8ec"] },
  { id: "glacier", name: "Glacier", tone: "light", c: ["#eef4fb", "#ffffff", "#2f6fed", "#1b2a3d"] },
  { id: "synthwave", name: "Synthwave", tone: "dark", c: ["#1a1033", "#27174d", "#ff2ec4", "#ffd6f6"] },
  { id: "matrix", name: "Matrix", tone: "dark", c: ["#050a05", "#0a130a", "#00ff41", "#39ff14"] },
  { id: "contraste", name: "Contraste élevé", tone: "dark", c: ["#000000", "#000000", "#ffd400", "#ffffff"] },
  { id: "light", name: "Clair", tone: "light", c: ["#f3f2ee", "#ffffff", "#c2600f", "#22221e"] },
  { id: "papier", name: "Papier", tone: "light", c: ["#f4ecd8", "#fbf6e9", "#a2622c", "#3b3226"] },
  { id: "sakura", name: "Sakura", tone: "light", c: ["#fbf3f5", "#ffffff", "#d6537a", "#3a2a30"] },
  { id: "custom", name: "Perso", tone: "dark", c: null },
];
// Pas de mode clair dans NoctysAI : les thèmes clairs sont retirés partout
for (let i = THEMES.length - 1; i >= 0; i--) if (THEMES[i].tone === "light") THEMES.splice(i, 1);

// Le sélecteur caché d'app.js doit connaître tous les thèmes
const themeSelect = document.getElementById("theme-switcher");
themeSelect.innerHTML = "";
THEMES.forEach(t => { const o = el("option", "", t.name); o.value = t.id; themeSelect.appendChild(o); });

const baseApplyTheme = window.applyTheme;
let themeReady = false;
window.applyTheme = applyTheme = function (theme) {
  if (!THEMES.some(t => t.id === theme)) theme = "noir";   // un ancien thème clair enregistré redevient Noir
  if (themeReady) {  // fondu doux, seulement quand on change de thème
    document.documentElement.classList.add("theme-fade");
    clearTimeout(window.__themeFade);
    window.__themeFade = setTimeout(() => document.documentElement.classList.remove("theme-fade"), 450);
  }
  const t = THEMES.find(x => x.id === theme);
  if (theme !== "custom") ["--bg", "--panel", "--text", "--accent"].forEach(v => document.documentElement.style.removeProperty(v));
  baseApplyTheme(theme);
  document.documentElement.setAttribute("data-tone", t.tone);
  document.querySelectorAll(".theme-card").forEach(c => c.classList.toggle("active", c.dataset.theme === theme));
};
// Nouvelle interface : le thème Noir devient celui par défaut (une seule fois, ton choix est gardé ensuite)
if (!store("uiV3")) { store("theme", "noir"); store("uiV3", "1"); }
applyTheme(store("theme") || "noir");
themeReady = true;

function renderThemes() {
  const grid = document.getElementById("themes-grid");
  grid.innerHTML = "";
  let custom = {};
  try { custom = JSON.parse(store("customTheme") || "{}"); } catch (_) {}
  const section = (title, sub) => { const h = el("div", "themes-section"); h.append(el("strong", "", title), el("span", "", sub)); grid.appendChild(h); };
  const card = (t) => {
    const colors = t.c || [custom.bg || "#15161b", custom.panel || "#1d1f26", custom.accent || "#ff8a3d", custom.text || "#ebe8e2"];
    const c = el("button", "theme-card" + (t.bg ? " animated" : ""));
    c.type = "button";
    c.dataset.theme = t.id;
    const prev = el("div", "theme-preview");
    prev.style.background = colors[0];
    if (t.fx) {
      prev.style.setProperty("--pa", t.fx[0]); prev.style.setProperty("--pb", t.fx[1]); prev.style.setProperty("--pc", t.fx[2]);
      prev.appendChild(el("div", "tp-fx"));
    }
    const side = el("div", "tp-side"); side.style.background = colors[1];
    const body = el("div", "tp-body");
    const l1 = el("div", "tp-line"); l1.style.background = colors[3];
    const l2 = el("div", "tp-line short"); l2.style.background = colors[3];
    const bubble = el("div", "tp-bubble"); bubble.style.background = colors[1];
    const btn = el("div", "tp-btn"); btn.style.background = t.fx ? `linear-gradient(135deg, ${t.fx[0]}, ${t.fx[1]})` : colors[2];
    body.append(l1, l2, bubble, btn);
    prev.append(side, body);
    c.append(prev, el("span", "", t.name));
    c.classList.toggle("active", store("theme") === t.id);
    c.addEventListener("click", () => {
      applyTheme(t.id);
      if (t.bg && window.setBackground) window.setBackground(t.bg);
      c.classList.remove("picked"); void c.offsetWidth; c.classList.add("picked");
    });
    grid.appendChild(c);
  };
  section("Thèmes animés", "fond noir, couleurs vives et fond animé assorti");
  THEMES.filter(t => t.bg).forEach(card);
  section("Thèmes classiques", "garde le fond animé que tu as choisi");
  THEMES.filter(t => !t.bg).forEach(card);
}
function openThemes() { (window.renderThemesV2 || renderThemes)(); document.getElementById("themes").classList.add("visible"); }
function closeThemes() { document.getElementById("themes").classList.remove("visible"); }
document.getElementById("theme-btn").addEventListener("click", openThemes);
document.getElementById("themes-close").addEventListener("click", closeThemes);
document.getElementById("themes").addEventListener("mousedown", (e) => { if (e.target.id === "themes") closeThemes(); });

// ---------- Modèles de messages ----------
const DEFAULT_PROMPTS = [
  { title: "Recherche approfondie", text: "Fais une recherche approfondie et recoupée sur : " },
  { title: "Corriger un bug", text: "Ce code plante. Trouve la cause, corrige-la, et teste la correction :\n\n" },
  { title: "Script Python complet", text: "Écris un script Python complet (avec tests) qui " },
  { title: "Tester dans la VM", text: "Écris ce programme dans vm_shared, ouvre-le dans VS Code dans ta VM et lance-le pour me montrer : " },
  { title: "Résumer un document", text: "Résume ce document en 10 points clés, puis liste les actions à faire : " },
  { title: "Comparer des options", text: "Compare ces options dans un tableau (prix, avantages, inconvénients), puis recommande la meilleure pour moi : " },
];
function getPrompts() {
  try { return JSON.parse(store("prompts")) || DEFAULT_PROMPTS; } catch (_) { return DEFAULT_PROMPTS; }
}
function setPrompts(list) { store("prompts", JSON.stringify(list)); }
function insertPrompt(p) {
  composerInput.value = p.text;
  autoGrow();
  composerInput.focus();
  composerInput.setSelectionRange(p.text.length, p.text.length);
  closePrompts();
}
function renderPrompts() {
  const list = document.getElementById("prompts-list");
  list.innerHTML = "";
  getPrompts().forEach((p, i) => {
    const row = el("div", "prompt-row");
    const b = el("button", "prompt-item");
    b.type = "button";
    b.append(el("strong", "", p.title), el("span", "", p.text.slice(0, 90)));
    b.addEventListener("click", () => insertPrompt(p));
    const del = el("button", "btn-danger-ghost btn-sm", "✕");
    del.title = "Supprimer ce modèle";
    del.addEventListener("click", (e) => { e.stopPropagation(); const l = getPrompts(); l.splice(i, 1); setPrompts(l); renderPrompts(); });
    row.append(b, del);
    list.appendChild(row);
  });
}
const promptsPop = document.getElementById("prompts-pop");
function closePrompts() { promptsPop.classList.remove("visible"); }
document.getElementById("prompts-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  if (promptsPop.classList.toggle("visible")) renderPrompts();
});
document.addEventListener("mousedown", (e) => {
  if (promptsPop.classList.contains("visible") && !promptsPop.contains(e.target) && e.target.id !== "prompts-btn") closePrompts();
});
document.getElementById("prompt-save-current").addEventListener("click", () => {
  const text = composerInput.value.trim();
  if (!text) { toast("Écris d'abord le message à garder dans la zone de texte.", "error"); return; }
  const title = prompt("Nom de ce modèle :", text.slice(0, 40));
  if (!title) return;
  setPrompts([{ title, text }, ...getPrompts()]);
  renderPrompts();
  toast("Modèle enregistré.", "success");
});

// ---------- Applications de la VM ----------
document.querySelectorAll("[data-vm-app]").forEach(b => b.addEventListener("click", async () => {
  b.disabled = true;
  try {
    const r = await (await fetch("/vm/open", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ app: b.dataset.vmApp }),
    })).json();
    toast(r.result, /Démarre|inconnue|invalide/.test(r.result) ? "error" : "success");
  } finally { b.disabled = false; }
}));
async function vmOpen(app) {
  const r = await (await fetch("/vm/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ app }) })).json();
  toast(r.result);
}

// ---------- Règles de l'IA (onglet Réglages) ----------
function ago(t) {
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return new Date(t * 1000).toLocaleDateString("fr-FR");
}
async function refreshRules() {
  const data = await (await fetch("/rules")).json();
  const list = document.getElementById("rules-list");
  list.innerHTML = "";
  (data.rules || []).forEach(r => {
    const row = el("div", "rule-row" + (r.enabled === false ? " off" : ""));
    const sw = el("label", "switch");
    const cb = el("input"); cb.type = "checkbox"; cb.checked = r.enabled !== false;
    cb.addEventListener("change", async () => {
      await fetch(`/rules/${r.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: cb.checked }) });
      refreshRules();
    });
    sw.append(cb, el("span"));
    const text = el("div", "rule-text", r.text);
    text.contentEditable = "true";
    text.spellcheck = true;
    text.title = "Clique pour modifier, Entrée pour enregistrer";
    text.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); text.blur(); } });
    text.addEventListener("blur", async () => {
      const t = text.textContent.trim();
      if (t === r.text) return;
      const res = await (await fetch(`/rules/${r.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: t }) })).json();
      toast(res.result, res.ok ? "success" : "error");
      refreshRules();
    });
    const who = el("span", `rule-who ${r.author === "IA" ? "ai" : ""}`, r.author === "IA" ? "par l'IA" : r.author === "défaut" ? "de base" : "par toi");
    const del = el("button", "btn-danger-ghost btn-sm", "✕");
    del.title = "Supprimer";
    del.addEventListener("click", async () => { await fetch(`/rules/${r.id}`, { method: "DELETE" }); refreshRules(); });
    row.append(sw, text, who, del);
    list.appendChild(row);
  });
  const journal = document.getElementById("rules-journal");
  journal.innerHTML = "";
  const entries = data.journal || [];
  if (!entries.length) journal.appendChild(el("div", "hint", "Aucun changement pour l'instant."));
  entries.slice(0, 30).forEach(e => {
    const row = el("div", "journal-row");
    const labels = { rule_add: "a ajouté la règle", rule_update: "a modifié la règle", rule_remove: "a supprimé la règle", setting: "a changé" };
    const who = e.author === "IA" ? "L'IA" : "Tu";
    let what = e.kind === "setting" ? `${e.key} : ${JSON.stringify(e.old)} → ${JSON.stringify(e.new)}` : `« ${(e.new || e.old || "").slice(0, 110)} »`;
    const main = el("div", "journal-main");
    main.append(el("strong", e.author === "IA" ? "ai" : "", who), document.createTextNode(` ${labels[e.kind] || e.kind} ${what}`));
    if (e.reason) main.appendChild(el("div", "journal-reason", `Raison : ${e.reason}`));
    const undo = el("button", "btn-ghost-sm", "Annuler");
    undo.addEventListener("click", async () => {
      const r = await (await fetch(`/rules/journal/${e.id}/undo`, { method: "POST" })).json();
      toast(r.result, "success");
      refreshRules();
      if (typeof loadSettings === "function") loadSettings();
    });
    row.append(main, el("span", "journal-time", ago(e.time)), undo);
    journal.appendChild(row);
  });
}
document.getElementById("rule-add-btn").addEventListener("click", async () => {
  const input = document.getElementById("rule-new");
  if (!input.value.trim()) { input.focus(); return; }
  const r = await (await fetch("/rules", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: input.value }) })).json();
  toast(r.result, r.ok ? "success" : "error");
  if (r.ok) input.value = "";
  refreshRules();
});
document.getElementById("rule-new").addEventListener("keydown", (e) => { if (e.key === "Enter") document.getElementById("rule-add-btn").click(); });
document.querySelector('.rail-btn[data-tab="settings"]').addEventListener("click", refreshRules);

// ---------- Palette de commandes (Ctrl+K) ----------
function goTab(tab) { document.querySelector(`.rail-btn[data-tab="${tab}"]`).click(); }
function commands() {
  const list = [
    ...[["chat", "💬", "Chat"], ["accounts", "⚿", "Comptes"], ["tasks", "⚙", "Tâches"], ["memory", "◈", "Mémoire"], ["extensions", "⧉", "Extensions"],
        ["code", "⌁", "Code & Thèmes"], ["files", "▤", "Fichiers"], ["models", "◎", "Modèles"], ["vm", "▢", "Machine virtuelle"],
        ["settings", "⚙", "Réglages"]].map(([t, i, n]) => ({ group: "Aller à", icon: i, label: n, run: () => goTab(t) })),
    { group: "Conversation", icon: "＋", label: "Nouvelle conversation", keys: "Alt N", run: () => document.getElementById("new-conversation-btn").click() },
    { group: "Conversation", icon: "⤓", label: "Exporter la conversation (Markdown)", run: () => document.getElementById("export-conversation-btn").click() },
    { group: "Conversation", icon: "↻", label: "Régénérer la dernière réponse", run: () => typeof regenerate === "function" && regenerate() },
    { group: "Conversation", icon: "■", label: "Arrêter la réponse en cours", keys: "Échap", run: () => document.getElementById("stop").click() },
    ...Object.entries(MODE_LABELS).map(([m, l], i) => ({ group: "Mode", icon: l.split(" ")[0], label: `Passer en mode ${l.split(" ")[1]}`, keys: `Alt ${i + 1}`, run: () => setMode(m) })),
    { group: "Mode", icon: "★", label: "Faire du mode actuel le mode par défaut", run: async () => {
      const r = await (await fetch("/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "chat.default_mode": window.currentMode() }) })).json();
      toast(r.result, "success");
    } },
    ...THEMES.map(t => ({ group: "Thème", icon: "◑", label: `Thème ${t.name}`, run: () => applyTheme(t.id) })),
    { group: "Thème", icon: "◑", label: "Voir tous les thèmes", run: openThemes },
    { group: "Machine virtuelle", icon: "▢", label: "Démarrer la VM", run: () => { goTab("vm"); document.getElementById("vm-start").click(); } },
    { group: "Machine virtuelle", icon: "⚕", label: "Réparer Docker (sandbox et VM)", run: () => window.openDockerRepair?.() },
    { group: "Apparence", icon: "◐", label: "Personnalisation complète", run: () => document.querySelector('.rail-btn[data-tab="code"]')?.click() },
    { group: "Extensions", icon: "◈", label: "Marketplace (Gmail, GitHub, Notion, Vercel…)", run: () => { document.querySelector('.rail-btn[data-tab="extensions"]')?.click(); setTimeout(() => showExt("market"), 50); } },
    { group: "Machine virtuelle", icon: "⌁", label: "Ouvrir VS Code dans la VM", run: () => vmOpen("vscode") },
    { group: "Machine virtuelle", icon: "▸", label: "Ouvrir un terminal dans la VM", run: () => vmOpen("terminal") },
    { group: "Machine virtuelle", icon: "◎", label: "Ouvrir Chromium dans la VM", run: () => vmOpen("chromium") },
    { group: "IA", icon: "✎", label: "Règles de l'IA", run: () => { goTab("settings"); setTimeout(() => document.getElementById("rules-list").scrollIntoView({ behavior: "smooth" }), 150); } },
    { group: "IA", icon: "⚿", label: "Gestionnaire de comptes", run: () => goTab("accounts") },
    { group: "IA", icon: "⏼", label: "Centre de contrôle", run: () => goTab("control") },
    { group: "IA", icon: "▦", label: "Système : RAM, processeur, carte graphique", run: () => goTab("system") },
    { group: "IA", icon: "⚡", label: "Activer le Mode IA (fermer l'inutile)", run: () => { goTab("system"); setTimeout(() => document.getElementById("sys-ia-mode")?.click(), 300); } },
    { group: "IA", icon: "◇", label: "Démarrer le mode apprentissage", run: () => { goTab("tasks"); document.getElementById("learning-start").click(); } },
    { group: "IA", icon: "?", label: "Guide de l'interface", run: () => document.getElementById("help-btn").click() },
    ...getPrompts().map(p => ({ group: "Modèles de messages", icon: "❝", label: p.title, hint: p.text.slice(0, 60), run: () => insertPrompt(p) })),
    ...(window.EXTRA_COMMANDS || []),
    ...(window.DYNAMIC_COMMANDS || []),
  ];
  return list;
}

const palette = document.getElementById("palette");
const paletteInput = document.getElementById("palette-input");
const paletteList = document.getElementById("palette-list");
let paletteItems = [], paletteIndex = 0;

function renderPalette() {
  const q = fold(paletteInput.value).trim().split(/\s+/).filter(Boolean);
  paletteItems = commands().filter(c => {
    if (c.always) return true;   // résultats de la recherche globale : déjà filtrés par le serveur
    const hay = fold(`${c.group} ${c.label} ${c.hint || ""}`);
    return q.every(w => hay.includes(w));
  }).slice(0, 60);
  paletteIndex = Math.min(paletteIndex, Math.max(0, paletteItems.length - 1));
  paletteList.innerHTML = "";
  let lastGroup = null;
  paletteItems.forEach((c, i) => {
    if (c.group !== lastGroup) { paletteList.appendChild(el("div", "palette-group", c.group)); lastGroup = c.group; }
    const row = el("button", "palette-item" + (i === paletteIndex ? " active" : ""));
    row.type = "button";
    row.append(el("span", "pi-icon", c.icon || "•"), el("span", "pi-label", c.label));
    if (c.hint) row.appendChild(el("span", "pi-hint", c.hint));
    if (c.keys) row.appendChild(el("kbd", "", c.keys));
    row.addEventListener("mousemove", () => { if (paletteIndex !== i) { paletteIndex = i; highlight(); } });
    row.addEventListener("click", () => runPalette(i));
    paletteList.appendChild(row);
  });
  if (!paletteItems.length) paletteList.appendChild(el("div", "palette-empty", "Aucune commande. Entrée enverra ce texte à l'IA."));
}
function highlight() {
  paletteList.querySelectorAll(".palette-item").forEach((r, i) => r.classList.toggle("active", i === paletteIndex));
  const a = paletteList.querySelector(".palette-item.active");
  if (a) a.scrollIntoView({ block: "nearest" });
}
function openPalette() {
  palette.classList.add("visible");
  paletteInput.value = "";
  paletteIndex = 0;
  renderPalette();
  paletteInput.focus();
}
function closePalette() { palette.classList.remove("visible"); }
function runPalette(i) {
  const c = paletteItems[i];
  closePalette();
  if (c) c.run();
  else if (paletteInput.value.trim()) { goTab("chat"); composerInput.value = paletteInput.value; autoGrow(); composerInput.focus(); }
}
paletteInput.addEventListener("input", () => { paletteIndex = 0; renderPalette(); });
paletteInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); paletteIndex = Math.min(paletteIndex + 1, paletteItems.length - 1); highlight(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); paletteIndex = Math.max(paletteIndex - 1, 0); highlight(); }
  else if (e.key === "Enter") { e.preventDefault(); runPalette(paletteIndex); }
  else if (e.key === "Escape") { e.preventDefault(); closePalette(); }
});
palette.addEventListener("mousedown", (e) => { if (e.target === palette) closePalette(); });
document.getElementById("palette-btn").addEventListener("click", openPalette);

// ---------- Raccourcis clavier ----------
document.addEventListener("keydown", (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    palette.classList.contains("visible") ? closePalette() : openPalette();
    return;
  }
  if (e.key === "Escape") {
    if (document.getElementById("themes").classList.contains("visible")) closeThemes();
    closePrompts();
  }
  if (e.altKey && !e.ctrlKey && ["1", "2", "3"].includes(e.key)) {
    e.preventDefault();
    setMode(["rapide", "auto", "ultra"][Number(e.key) - 1]);
  }
  if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === "n") {
    e.preventDefault();
    document.getElementById("new-conversation-btn").click();
  }
  if (e.key === "/" && !typing && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    goTab("chat");
    composerInput.focus();
  }
});
