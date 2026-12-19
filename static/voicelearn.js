// ===================================================================================
// « Apprendre ma voix » : un enregistrement guidé pour que l'IA reconnaisse ta voix (et celle de tes amis qui acceptent).
//  - 10 phrases à lire (dont 5 avec son nom, pour bien se réveiller quand c'est TOI qui l'appelles)
//  - jauge de niveau en direct, arrêt automatique au silence, contrôle de qualité (trop bas, saturé, bruit…)
//  - à la fin : cohérence de ta voix, seuil calibré pour toi, variantes du nom apprises, et « Tester ma voix »
// L'audio reste sur ton PC (profils vocaux dans memory/voix), supprimable à tout moment.
// ===================================================================================
(function () {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const api = async (m, u, b) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json", "X-Agent-UI": "1" }, body: b ? JSON.stringify(b) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok && !j.error) j.error = `Erreur ${r.status}`; return j; };
  const say = (m, k) => typeof toast === "function" && toast(m, k || "info");
  const btn = (t, c, fn) => { const b = el("button", c || "btn-sm", t); b.type = "button"; if (fn) b.addEventListener("click", fn); return b; };

  // ---------------------------------------------------------------- enregistreur (WAV 16 kHz mono)
  async function recorder(onLevel) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 } });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = []; let on = true;
    proc.onaudioprocess = (e) => { if (!on) return; const d = e.inputBuffer.getChannelData(0); chunks.push(new Float32Array(d));
      let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i]; onLevel && onLevel(Math.sqrt(s / d.length)); };
    src.connect(proc); proc.connect(ctx.destination);
    return {
      async stop() {
        on = false; proc.disconnect(); src.disconnect(); stream.getTracks().forEach(t => t.stop());
        const sr = ctx.sampleRate; await ctx.close().catch(() => {});
        const n = chunks.reduce((a, c) => a + c.length, 0), all = new Float32Array(n); let o = 0; chunks.forEach(c => { all.set(c, o); o += c.length; });
        return toWav(resample(all, sr, 16000), 16000);
      },
    };
  }
  function resample(x, from, to) {
    if (from === to) return x;
    const n = Math.floor(x.length * to / from), out = new Float32Array(n), r = from / to;
    for (let i = 0; i < n; i++) { const p = i * r, j = Math.floor(p), f = p - j; out[i] = (x[j] || 0) * (1 - f) + (x[j + 1] || 0) * f; }
    return out;
  }
  function toWav(x, sr) {
    const b = new ArrayBuffer(44 + x.length * 2), v = new DataView(b);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + x.length * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, x.length * 2, true);
    for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
    return new Uint8Array(b);
  }
  const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };

  // enregistre une phrase : s'arrête tout seul après ~1,2 s de silence qui suit la parole (ou au maximum)
  async function capture(meter, maxS, onState) {
    let spoke = false, quiet = 0, peak = 0, last = performance.now(), stopT = 0, done;
    const finished = new Promise(r => { done = r; });
    const rec = await recorder((lvl) => {
      const now = performance.now(), dt = now - last; last = now; peak = Math.max(peak * 0.95, lvl);
      meter.style.setProperty("--lvl", Math.min(1, lvl * 7).toFixed(3));
      if (lvl > 0.03) { spoke = true; quiet = 0; onState && onState("parle"); } else if (spoke) { quiet += dt; if (quiet > 1200) done(); }
    });
    stopT = setTimeout(done, maxS * 1000);
    await finished; clearTimeout(stopT);
    meter.style.setProperty("--lvl", 0);
    return rec.stop();
  }
  window.VoiceLearnCore = { recorder, capture, toWav, b64 };

  // ---------------------------------------------------------------- assistant
  async function open(o) {
    o = o || {};
    const script = await api("GET", "/listen/enroll/script");
    let pid = o.pid || null, name = o.name || "", owner = o.owner !== false && !o.pid;
    const m = el("div", "arena ch-dlg visible vl-dlg"); m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-label", "Apprendre ma voix");
    const box = el("div", "ar-box ch-box"); const h = el("header", "ar-head"); const x = btn("×", "ar-x"); x.setAttribute("aria-label", "Fermer");
    h.append(el("h2", "", owner ? "Apprendre ma voix" : `Apprendre la voix de ${name || "…"}`), x);
    const body = el("div", "ch-body vl-body"); box.append(h, body); m.appendChild(box); document.body.appendChild(m);
    let closed = false; const close = () => { closed = true; m.remove(); o.onDone && o.onDone(); };
    x.addEventListener("click", close); m.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });

    // étape 0 : présentation + accord
    const intro = () => {
      body.innerHTML = "";
      body.append(el("p", "vl-lead", `${script.phrases.length} phrases à lire, environ 2 minutes. Elle apprend le timbre de ${owner ? "ta" : "sa"} voix et comment ${owner ? "tu" : "il/elle"} dis « ${script.name} », pour te reconnaître et ne pas se réveiller pour rien.`));
      const tips = el("ul", "vl-tips"); ["Mets-toi dans un endroit calme, à ta distance habituelle du micro.", "Parle normalement, comme quand tu lui parles.", "L'enregistrement s'arrête tout seul quand tu as fini la phrase."].forEach(t => tips.appendChild(el("li", "", t)));
      body.appendChild(tips);
      let nm = null; if (!pid && !owner) { nm = el("input", "cp-input"); nm.placeholder = "Prénom ou pseudo"; nm.value = name; nm.setAttribute("aria-label", "Prénom"); body.appendChild(nm); }
      const ck = el("label", "cp-mini vl-consent"); const ci = el("input"); ci.type = "checkbox"; ci.checked = !!pid;
      ck.append(ci, el("span", "", owner ? "J'accepte que NoctysAI enregistre ma voix sur ce PC pour me reconnaître (supprimable à tout moment)." : "Cette personne est d'accord pour que sa voix soit enregistrée et reconnue sur ce PC."));
      if (!pid) body.appendChild(ck);
      body.appendChild(el("small", "cp-note", script.engine === "neural" ? "Reconnaissance précise (réseau de neurones) installée." : "Reconnaissance rapide intégrée. Pour plus de précision, installe le module de reconnaissance vocale (resemblyzer) : il réutilisera ces enregistrements."));
      const go = btn("Commencer", "btn-sm vl-go", async () => {
        if (!pid) {
          if (!ci.checked) return say("Coche la case d'accord pour continuer.", "error");
          const r = await api("POST", "/listen/profiles", { name: owner ? "Moi" : (nm && nm.value) || name, owner, consent: true });
          if (r.error) return say(r.error, "error"); pid = r.id; name = r.name;
        }
        step(0);
      });
      body.appendChild(go); go.focus();
    };

    // étapes : une phrase chacune
    const results = {};
    const step = async (i) => {
      if (closed) return;
      if (i >= script.phrases.length) return finish();
      const ph = script.phrases[i];
      body.innerHTML = "";
      const dots = el("div", "vl-dots"); script.phrases.forEach((_, k) => dots.appendChild(el("span", "vl-dot" + (results[k] ? " ok" : k === i ? " on" : ""))));
      body.append(dots, el("small", "vl-kind", ph.kind === "wake" ? `Phrase ${i + 1} / ${script.phrases.length} · avec son nom` : ph.kind === "free" ? `Phrase ${i + 1} / ${script.phrases.length} · libre` : `Phrase ${i + 1} / ${script.phrases.length}`));
      body.appendChild(el("p", "vl-text", ph.text));
      const meter = el("div", "vl-meter"); meter.appendChild(el("span")); body.appendChild(meter);
      const status = el("p", "vl-status", "Appuie sur Enregistrer, puis lis la phrase."); body.appendChild(status);
      const row = el("div", "vl-row"); body.appendChild(row);
      const rec = btn("● Enregistrer", "btn-sm vl-rec", async () => {
        rec.disabled = true; skip.disabled = true; rec.textContent = "● J'écoute…"; status.textContent = "Parle maintenant…"; meter.classList.add("on");
        let wav; try { wav = await capture(meter, ph.kind === "free" ? 15 : 9, () => { status.textContent = "Je t'entends…"; }); }
        catch (e) { meter.classList.remove("on"); rec.disabled = false; skip.disabled = false; rec.textContent = "● Enregistrer"; status.textContent = "Micro indisponible : " + (e.message || e); return; }
        meter.classList.remove("on"); status.textContent = "J'analyse…";
        const r = await api("POST", `/listen/profiles/${pid}/samples`, { wav_b64: b64(wav), kind: ph.kind, text: ph.text, index: ph.i, name: script.name });
        if (r.error) { status.textContent = r.error; rec.disabled = false; skip.disabled = false; rec.textContent = "● Recommencer"; return; }
        if (!r.ok) { status.className = "vl-status bad"; status.textContent = (r.quality && r.quality.reason) || "Pas assez clair."; rec.disabled = false; skip.disabled = false; rec.textContent = "● Recommencer"; return; }
        results[i] = r; status.className = "vl-status good";
        status.textContent = "✓ Parfait" + (r.alias ? ` — j'ai aussi appris que Whisper t'entend dire « ${r.alias} »` : "");
        setTimeout(() => step(i + 1), r.alias ? 1600 : 700);
      });
      const skip = btn(ph.kind === "free" ? "Passer" : "Passer cette phrase", "btn-ghost-sm", () => step(i + 1));
      const back = btn("← Précédente", "btn-ghost-sm", () => step(Math.max(0, i - 1))); back.disabled = i === 0;
      row.append(back, skip, rec); rec.focus();
    };

    // fin : bilan + test
    const finish = async () => {
      const p = await api("GET", "/listen/profiles/" + pid);
      body.innerHTML = "";
      const n = p.trained || 0;
      const card = el("div", "vl-done"); card.append(el("span", "vl-big", n >= 6 ? "🎉" : n >= 3 ? "👍" : "🤔"),
        el("b", "", n >= 6 ? "Voix apprise !" : n >= 3 ? "Voix apprise (un peu juste)" : "Pas assez d'enregistrements"),
        el("small", "", `${n} enregistrement(s) · cohérence ${Math.round((p.consistency || 0) * 100)} % · seuil personnel ${Math.round((p.threshold || 0) * 100)} %` + ((p.wake_aliases || []).length ? ` · variantes du nom : ${p.wake_aliases.join(", ")}` : "")));
      body.appendChild(card);
      if (n < 3) body.appendChild(el("p", "cp-note", "Il faut au moins 3 phrases réussies pour qu'elle te reconnaisse. Tu peux en refaire."));
      const t = el("div", "vl-test"); const out = el("p", "vl-status", "Dis une phrase de ton choix : elle te dit si elle te reconnaît."); const meter = el("div", "vl-meter"); meter.appendChild(el("span"));
      const test = btn("🎙 Tester ma voix", "btn-sm", async () => {
        test.disabled = true; meter.classList.add("on"); out.className = "vl-status"; out.textContent = "Parle…";
        try { const wav = await capture(meter, 8); meter.classList.remove("on"); out.textContent = "J'écoute…";
          const r = await api("POST", "/listen/identify", { wav_b64: b64(wav) });
          if (r.error || !r.ok) { out.className = "vl-status bad"; out.textContent = r.error || r.reason || "Je n'ai pas pu analyser."; }
          else if (r.sure) { out.className = "vl-status good"; out.textContent = `✓ C'est ${r.speaker.owner ? "toi" : r.speaker.name} (ressemblance ${Math.round(r.score * 100)} %).`; }
          else { out.className = "vl-status bad"; out.textContent = `Je ne suis pas sûre (plus proche : ${r.best}, ${Math.round(r.score * 100)} % pour un seuil de ${Math.round((r.threshold || 0) * 100)} %). ${r.quality && !r.quality.ok ? r.quality.reason : "Refais quelques phrases dans les mêmes conditions."}`; }
        } catch (e) { out.textContent = "Micro indisponible : " + (e.message || e); }
        meter.classList.remove("on"); test.disabled = false;
      });
      t.append(test, meter, out); body.appendChild(t);
      const row = el("div", "vl-row");
      row.append(btn("Refaire des phrases", "btn-ghost-sm", () => step(0)));
      if (owner) { const only = btn("Ne réagir qu'à ma voix", "btn-ghost-sm", async () => { await api("POST", "/companion/settings", { key: "listen.only_me", value: true }); say("Elle ne réagira qu'à ta voix.", "success"); only.disabled = true; }); if (n < 3) only.disabled = true; row.appendChild(only); }
      row.append(btn("Terminer", "btn-sm", close)); body.appendChild(row);
    };
    if (pid) step(0); else intro();
  }
  window.VoiceLearn = { open };
})();
