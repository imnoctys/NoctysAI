// ===================================================================================
// Logos : modèles d'IA, intégrations, extensions. Les images passent par /logo (cache sur le disque),
// et si aucune source ne répond, la tuile affiche l'initiale : jamais d'image cassée.
// ===================================================================================
(function () {
  const MODEL_FAMILIES = [
    [/qwen|qwq/i, "lobe:qwen-color|si:alibabacloud|fav:qwen.ai"],
    [/gemma|gemini/i, "lobe:gemma-color|lobe:gemini-color|si:googlegemini"],
    [/gpt-?oss|openai|gpt-?\d/i, "lobe:openai|fav:openai.com"],
    [/llama|meta/i, "lobe:meta-color|si:meta"],
    [/mistral|mixtral|codestral|devstral|magistral|ministral/i, "lobe:mistral-color|si:mistralai|fav:mistral.ai"],
    [/deepseek/i, "lobe:deepseek-color|fav:deepseek.com"],
    [/\bphi\d?|phi-?\d|microsoft/i, "lobe:microsoft-color|fav:microsoft.com"],
    [/granite|ibm/i, "lobe:ibm|si:ibm"],
    [/nomic/i, "lobe:nomic|fav:nomic.ai"],
    [/bge|baai/i, "lobe:baai|fav:baai.ac.cn"],
    [/glm/i, "lobe:chatglm-color|lobe:zhipu-color"],
    [/kimi|moonshot/i, "lobe:moonshot|fav:moonshot.ai"],
    [/minimax/i, "lobe:minimax-color"],
    [/command|cohere|aya/i, "lobe:cohere-color|fav:cohere.com"],
    [/hermes|nous/i, "lobe:nousresearch|fav:nousresearch.com"],
    [/smollm|huggingface|hf\.co/i, "lobe:huggingface-color|si:huggingface"],
    [/olmo|allenai/i, "lobe:ai2-color|fav:allenai.org"],
    [/falcon/i, "lobe:tii-color|fav:tii.ae"],
    [/nemotron|nvidia/i, "lobe:nvidia-color|si:nvidia"],
    [/grok|xai\b/i, "lobe:grok|lobe:xai"],
    [/claude|anthropic/i, "lobe:claude-color|lobe:anthropic"],
    [/sonar|perplexity/i, "lobe:perplexity-color|si:perplexity"],
    [/hunyuan|tencent/i, "lobe:hunyuan-color|lobe:tencent-color"],
    [/ernie|baidu/i, "lobe:wenxin-color|lobe:baidu-color"],
    [/\byi[-:]|01-?ai/i, "lobe:yi-color"],
    [/internlm|internvl/i, "lobe:internlm-color"],
    [/exaone|lg ai/i, "lobe:lg-color"],
    [/doubao|bytedance|seed-/i, "lobe:doubao-color|lobe:bytedance-color"],
    [/stepfun|step-/i, "lobe:stepfun-color"],
    [/reka/i, "lobe:reka-color"],
    [/jamba|ai21/i, "lobe:ai21-color"],
    [/dolphin|cognitive/i, "lobe:ollama|si:ollama"],
    [/starcoder|bigcode/i, "lobe:bigcode-color|lobe:huggingface-color"],
    [/wizard/i, "lobe:microsoft-color"],
    [/flux|black-?forest/i, "lobe:flux|lobe:bfl"],
    [/stable|sdxl|stability/i, "lobe:stability-color"],
    [/whisper/i, "lobe:openai"],
    [/llava|moondream|minicpm/i, "lobe:ollama|si:ollama"],
  ];
  // Couleur de la tuile de repli (initiale) par famille : on reconnaît le modèle même sans image
  const FAMILY_TINT = [
    [/qwen|qwq/i, "#615ced"], [/gemma|gemini/i, "#3d7bf7"], [/gpt|openai/i, "#10a37f"], [/llama|meta/i, "#0668e1"],
    [/mistral|mixtral|stral/i, "#fa520f"], [/deepseek/i, "#4d6bfe"], [/phi|microsoft/i, "#00a4ef"], [/glm|zhipu/i, "#3859ff"],
    [/kimi|moonshot/i, "#16191e"], [/hermes|nous/i, "#8b5cf6"], [/granite|ibm/i, "#0f62fe"], [/nemotron|nvidia/i, "#76b900"],
    [/command|cohere/i, "#39594d"], [/grok|xai/i, "#222"], [/claude|anthropic/i, "#d97757"], [/dolphin/i, "#0ea5e9"],
  ];
  function tint(name) { for (const [re, c] of FAMILY_TINT) if (re.test(name)) return c; return ""; }

  function modelChain(name) {
    const n = String(name || "");
    for (const [re, chain] of MODEL_FAMILIES) if (re.test(n)) return chain;
    return "lobe:ollama|si:ollama";
  }

  function initials(label) {
    const words = String(label || "?").replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/);
    return ((words[0] || "?")[0] + (words.length > 1 ? words[1][0] : "")).toUpperCase();
  }

  // Tuile de logo : <span class="logo-tile"><img></span>, l'initiale sert de repli
  function tile(chain, label, size) {
    const t = document.createElement("span");
    t.className = "logo-tile";
    if (size) t.style.setProperty("--lt", size + "px");
    t.dataset.l = initials(label);
    if (chain) {
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      const base = "/logo?c=" + encodeURIComponent(chain);
      img.src = base;
      // Le serveur ne fait jamais attendre : un logo pas encore en cache répond 404 tout de suite et se
      // télécharge en fond. On montre l'initiale, puis on réessaie deux fois (4 s puis 15 s).
      let tries = 0;
      img.addEventListener("error", () => {
        t.classList.add("is-mono");
        t.classList.remove("is-img");
        if (tries >= 2 || !img.isConnected && tries > 0) return;
        const delay = tries === 0 ? 4000 : 15000;
        tries++;
        setTimeout(() => { if (t.isConnected) img.src = base + "&r=" + tries; }, delay);
      });
      img.addEventListener("load", () => { t.classList.remove("is-mono"); t.classList.add("is-img"); });
      t.appendChild(img);
    } else {
      t.classList.add("is-mono");
    }
    return t;
  }

  // Initiale lisible : « huihui_ai/gemma-4-abliterated:26b » → « Ge »
  const modelLabel = (name) => String(name || "").trim().split(/\s+/)[0].split("/").pop().split(":")[0].replace(/[-_.]/g, " ");
  // Remplit tous les <span data-logo="..."> de la page
  function hydrate(root) {
    (root || document).querySelectorAll("[data-logo]:not([data-logo-done])").forEach(span => {
      span.dataset.logoDone = "1";
      span.appendChild(tile(span.dataset.logo, span.dataset.label || "", +span.dataset.size || 36));
    });
  }
  document.addEventListener("DOMContentLoaded", () => hydrate());
  if (document.readyState !== "loading") setTimeout(hydrate, 0);
  function model(name, size) {
    const t = tile(modelChain(name), modelLabel(name).split(" ")[0], size);
    const c = tint(String(name || ""));
    if (c) t.style.setProperty("--lt-tint", c);
    t.title = String(name || "");
    return t;
  }
  window.Logo = { hydrate, modelChain, tile, tint, model };
})();
