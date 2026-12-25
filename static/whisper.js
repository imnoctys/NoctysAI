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

  const micro = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  // Enregistre jusqu'au silence (ou jusqu'à stop()). Renvoie { done: Promise<Blob>, stop() }. Avec opts.stream, le micro déjà ouvert sert et reste ouvert.
  function record(opts) {
    opts = Object.assign({ silenceMs: 1200, maxMs: 45000, waitMs: 12000, auto: true, onLevel: null, onSpeech: null }, opts || {});
    let stopFn = () => {}, manual = false;
    const done = (async () => {
      const stream = opts.stream || await micro();
      const type = mime();
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks = [];
      rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const an = ac.createAnalyser(); an.fftSize = 1024;
      const src = ac.createMediaStreamSource(stream), sp = ac.createScriptProcessor(2048, 1, 1); src.connect(an); src.connect(sp); sp.connect(ac.destination);
      const buf = new Float32Array(an.fftSize), sens = Math.pow(2, (5 - (P.sensitivity || 5)) / 2.5);      // réglage du Compagnon : 10 entend un murmure, 1 ignore presque tout
      let spoke = false, lastVoice = performance.now(), t0 = performance.now(), t1 = 0, noise = 0.008;
      const finished = new Promise((res) => { rec.onstop = () => res(); });
      const end = () => { if (rec.state !== "inactive") rec.stop(); };
      stopFn = end;
      const tick = () => {
        an.getFloatTimeDomainData(buf);
        let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        if (!spoke && performance.now() - t0 < 600) noise = Math.max(noise, rms * 1.15);   // bruit de fond mesuré au début
        const loud = rms > Math.max(0.012, noise * 2.2) * sens;
        if (loud) { lastVoice = performance.now(); if (!spoke) { spoke = true; t1 = lastVoice; opts.onSpeech && opts.onSpeech(); } }
        opts.onLevel && opts.onLevel(Math.min(1, rms * 12), loud);
        const now = performance.now();
        if (opts.auto && spoke && now - lastVoice > opts.silenceMs) return end();
        if (now - (opts.auto && spoke ? t1 : t0) > opts.maxMs && (spoke || !opts.auto)) return end();      // la limite compte à partir du moment où tu parles
        if (opts.auto && !spoke && now - t0 > opts.waitMs) return end();   // personne ne parle
      };
      rec.start(250); sp.onaudioprocess = tick;      // rythmé par le micro : marche aussi quand la fenêtre est cachée ou réduite
      await finished;
      sp.onaudioprocess = null;
      if (!opts.stream) stream.getTracks().forEach(t => t.stop()); ac.close().catch(() => {});
      return spoke || manual || !opts.auto ? new Blob(chunks, { type: type || "audio/webm" }) : null;
    })();
    return { done, stop: () => { manual = true; stopFn(); } };
  }
  async function transcribe(blob) {
    if (!blob || blob.size < 800) return "";
    const r = await fetch(`/stt?model=${encodeURIComponent(P.model || "")}&lang=fr&hint=${encodeURIComponent(P.hint || "")}`, { method: "POST", headers: { "Content-Type": blob.type || "audio/webm" }, body: blob });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Transcription impossible.");
    return (j.text || "").trim();
  }
  // Qui parle ? Le son est ramené à 16 kHz et comparé, sur ce PC, aux voix que tu as apprises à NoctysAI.
  async function identify(blob, learn) {
    const ac = new (window.AudioContext || window.webkitAudioContext)(), a = await ac.decodeAudioData(await blob.arrayBuffer()); ac.close().catch(() => {});
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(a.duration * 16000)), 16000), s = off.createBufferSource(); s.buffer = a; s.connect(off.destination); s.start(); const x = (await off.startRendering()).getChannelData(0);
    const v = new DataView(new ArrayBuffer(44 + x.length * 2)), w = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, "RIFF"); v.setUint32(4, 36 + x.length * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, x.length * 2, true);
    for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
    const u = new Uint8Array(v.buffer); let b = ""; for (let i = 0; i < u.length; i += 32768) b += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
    return (await fetch("/listen/identify", { method: "POST", headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: JSON.stringify({ wav_b64: btoa(b), learn: !!learn }) })).json();
  }
  window.LocalSTT = {
    identify, micro,
    enabled: () => P.engine === "whisper" && !!window.MediaRecorder,
    prefs: () => P,
    set: (patch) => { Object.assign(P, patch); save(); },
    record, transcribe,
    status: () => fetch("/stt/status").then(r => r.json()),
    install: () => fetch("/stt/install", { method: "POST", headers: { "X-Agent-UI": "1" } }).then(r => r.json()),
  };
})();
