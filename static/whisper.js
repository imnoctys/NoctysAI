// ===================================================================================
// Dictée locale (Whisper sur ton PC) : enregistre ta voix, détecte la fin de phrase (silence),
// et envoie l'audio au serveur local qui le transcrit — sans Internet, par ta carte graphique.
// Utilisée par le micro de la barre de saisie et par la conversation vocale quand
// « Dictée : Whisper (sur ce PC) » est choisi dans le Studio voix.
// ===================================================================================
(function () {
  const KEY = "sttPrefs";
  let P = { engine: "browser", model: "" };
  try { Object.assign(P, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (_) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (_) {} };
  const mime = () => ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";

  // Enregistre jusqu'au silence (ou jusqu'à stop()). Renvoie { done: Promise<Blob>, stop() }.
  function record(opts) {
    opts = Object.assign({ silenceMs: 1200, maxMs: 45000, auto: true, onLevel: null, onSpeech: null }, opts || {});
    let stopFn = () => {}, manual = false;
    const done = (async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const type = mime();
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks = [];
      rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const an = ac.createAnalyser(); an.fftSize = 1024;
      ac.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      let spoke = false, lastVoice = performance.now(), t0 = performance.now(), noise = 0.008, raf = 0;
      const finished = new Promise((res) => { rec.onstop = () => res(); });
      const end = () => { if (rec.state !== "inactive") rec.stop(); };
      stopFn = end;
      const tick = () => {
        an.getFloatTimeDomainData(buf);
        let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        if (!spoke && performance.now() - t0 < 600) noise = Math.max(noise, rms * 1.15);   // bruit de fond mesuré au début
        const loud = rms > Math.max(0.012, noise * 2.2);
        if (loud) { lastVoice = performance.now(); if (!spoke) { spoke = true; opts.onSpeech && opts.onSpeech(); } }
        opts.onLevel && opts.onLevel(Math.min(1, rms * 12), loud);
        const now = performance.now();
        if (opts.auto && spoke && now - lastVoice > opts.silenceMs) return end();
        if (now - t0 > opts.maxMs) return end();
        if (opts.auto && !spoke && now - t0 > 12000) return end();   // personne ne parle
        raf = requestAnimationFrame(tick);
      };
      rec.start(250); tick();
      await finished;
      cancelAnimationFrame(raf);
      stream.getTracks().forEach(t => t.stop()); ac.close().catch(() => {});
      return spoke || manual || !opts.auto ? new Blob(chunks, { type: type || "audio/webm" }) : null;
    })();
    return { done, stop: () => { manual = true; stopFn(); } };
  }
  async function transcribe(blob) {
    if (!blob || blob.size < 800) return "";
    const r = await fetch(`/stt?model=${encodeURIComponent(P.model || "")}&lang=fr`, { method: "POST", headers: { "Content-Type": blob.type || "audio/webm" }, body: blob });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Transcription impossible.");
    return (j.text || "").trim();
  }
  window.LocalSTT = {
    enabled: () => P.engine === "whisper" && !!window.MediaRecorder,
    prefs: () => P,
    set: (patch) => { Object.assign(P, patch); save(); },
    record, transcribe,
    status: () => fetch("/stt/status").then(r => r.json()),
    install: () => fetch("/stt/install", { method: "POST", headers: { "X-Agent-UI": "1" } }).then(r => r.json()),
  };
})();
