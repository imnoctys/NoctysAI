// ===================================================================================
// Lecteur Spotify intégré (Web Playback SDK officiel) : la musique joue sur CE PC, dans l'interface,
// sans lancer l'application Spotify. Aucun processus en plus, Spicetify n'est pas touché.
// Demande Spotify Premium, la permission « streaming » et le module de lecture protégée du navigateur
// (Widevine). Son état est visible dans l'onglet Appareils du lecteur, avec de quoi le réparer.
// ===================================================================================
(() => {
  const S = { device: "", status: "off", detail: "", player: null, sdk: null, starting: false };
  const TEXT = {
    off: "Lecteur intégré désactivé.",
    waiting: "Connecte Spotify pour l'activer.",
    starting: "Démarrage du lecteur intégré…",
    ready: "Prêt : la musique peut jouer sur ce PC.",
    reconnect: "Une reconnexion à Spotify est nécessaire (permission « streaming »).",
    premium: "Spotify n'autorise le lecteur intégré qu'avec un compte Premium.",
    drm: "Le navigateur n'a pas encore son module de lecture protégée (Widevine).",
    blocked: "Le lecteur Spotify (sdk.scdn.co) n'a pas pu être chargé : connexion ou bloqueur ?",
    error: "Le lecteur intégré n'a pas démarré.",
  };
  const listeners = new Set();
  function set(status, detail = "") {
    S.status = status;
    S.detail = detail;
    listeners.forEach(fn => { try { fn(S.status); } catch (_) {} });
  }

  window.spWeb = {
    get device() { return S.status === "ready" ? S.device : ""; },
    get status() { return S.status; },
    get text() { return TEXT[S.status] + (S.detail ? ` (${S.detail})` : ""); },
    get needsReconnect() { return S.status === "reconnect"; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async activate() { try { await S.player?.activateElement?.(); } catch (_) {} },
    retry: () => restart(),
    ensure: () => { if (["off", "waiting", "error", "blocked"].includes(S.status)) start(); },
  };
  const enabled = () => { try { return localStorage.getItem("spWebPlayer") !== "0"; } catch (_) { return true; } };
  const post = (device_id) => fetch("/spotify/web-device", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ device_id }) }).catch(() => {});

  async function token() {
    const r = await fetch("/spotify/web-token", { headers: { "X-Agent-UI": "1" } });
    const j = await r.json();
    if (!j.token) throw new Error(j.error || "jeton indisponible");
    return j.token;
  }

  // Le SDK a besoin de la lecture protégée (EME + Widevine). Absente : message clair au lieu d'un échec muet
  async function drmOk() {
    if (!navigator.requestMediaKeySystemAccess) return false;
    try {
      await navigator.requestMediaKeySystemAccess("com.widevine.alpha", [{
        initDataTypes: ["cenc"],
        audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }],
      }]);
      return true;
    } catch (_) { return false; }
  }

  function loadSdk() {
    if (window.Spotify?.Player) return Promise.resolve();
    if (S.sdk) return S.sdk;
    S.sdk = new Promise((resolve, reject) => {
      window.onSpotifyWebPlaybackSDKReady = () => resolve();
      const s = document.createElement("script");
      s.src = "https://sdk.scdn.co/spotify-player.js";
      s.async = true;
      s.onerror = () => { S.sdk = null; s.remove(); reject(new Error("sdk")); };
      document.head.appendChild(s);
      setTimeout(() => reject(new Error("délai")), 20000);
    });
    return S.sdk;
  }

  async function start() {
    if (S.starting || S.status === "ready") return;
    if (!enabled()) return set("off");
    let st;
    try { st = await (await fetch("/spotify/status")).json(); } catch (_) { return; }
    if (!st.connected) return set("waiting");
    if (!st.web_player) return set("reconnect");
    S.starting = true;
    set("starting");
    try {
      if (!(await drmOk())) return set("drm");
      try { await loadSdk(); } catch (_) { return set("blocked"); }
      const player = new Spotify.Player({
        name: "NoctysAI", volume: 0.6,
        getOAuthToken: (cb) => token().then(cb).catch(() => set("reconnect")),
      });
      S.player = player;
      player.addListener("ready", ({ device_id }) => { S.device = device_id; set("ready"); post(device_id); });
      player.addListener("not_ready", () => { set("starting", "connexion perdue, reprise…"); post(""); });
      player.addListener("authentication_error", () => set("reconnect"));
      player.addListener("account_error", () => set("premium"));
      player.addListener("initialization_error", (e) => set(/eme|drm|widevine|keysystem/i.test(e.message) ? "drm" : "error", e.message));
      player.addListener("playback_error", (e) => console.warn("Lecteur Spotify :", e.message));
      const ok = await player.connect();
      if (!ok && S.status === "starting") set("error", "connexion refusée par Spotify");
      // Pas de « ready » au bout de 15 s : on le dit au lieu de rester bloqué sur « Démarrage »
      setTimeout(() => { if (S.status === "starting") set("error", "pas de réponse de Spotify"); }, 15000);
    } finally {
      S.starting = false;
    }
  }

  async function restart() {
    try { S.player?.disconnect(); } catch (_) {}
    S.player = null;
    S.device = "";
    post("");
    set("off");
    await start();
  }

  // Les navigateurs exigent un geste de l'utilisateur avant de jouer du son
  document.addEventListener("pointerdown", () => window.spWeb.activate(), { once: true });
  window.addEventListener("beforeunload", () => { try { S.player?.disconnect(); } catch (_) {} });
  // Spotify connecté plus tard (ou serveur revenu) : on démarre sans recharger la page
  setInterval(() => { if (["waiting", "off"].includes(S.status) && enabled() && !document.hidden) start(); }, 30000);
  window.addEventListener("agent:reconnected", () => window.spWeb.ensure());
  start();
})();
