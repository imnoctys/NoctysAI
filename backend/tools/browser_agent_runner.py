"""Exécute une tâche browser-use (https://github.com/browser-use/browser-use) dans un processus à part.

Lit sur l'entrée standard un JSON : {task, model, base_url, api_key, headless, user_data_dir, max_steps,
use_vision, executable_path}. Écrit sur la sortie une ligne JSON par événement :
  {"type": "step", "n", "url", "title", "goal", "actions", "screenshot"}   (capture en JPEG base64, réduite)
  {"type": "done", "ok", "result", "urls"}   ou   {"type": "error", "error"}
Un processus séparé : browser-use et ses dépendances ne peuvent ni bloquer ni faire planter le serveur.
"""
import asyncio
import base64
import io
import json
import os
import sys

RULES = (
    "\n\nRÈGLES (obligatoires) : ne contourne jamais un CAPTCHA, une vérification anti-robot, une connexion à un "
    "compte, une double authentification, une vérification d'identité ou un paiement. Si la page en demande un, "
    "arrête-toi et explique précisément ce que l'utilisateur doit faire lui-même. N'achète rien, n'envoie rien "
    "et ne publie rien sans que la tâche le demande explicitement. Réponds en français."
)


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def small_jpeg(b64png: str | None) -> str | None:
    if not b64png:
        return None
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(base64.b64decode(b64png))).convert("RGB")
        im.thumbnail((960, 600))
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=62)
        return base64.b64encode(buf.getvalue()).decode()
    except Exception:
        return b64png if len(b64png) < 900_000 else None


def find_browser() -> str | None:
    cands = [
        os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%LocalAppData%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe"),
        os.path.expandvars(r"%LocalAppData%\BraveSoftware\Brave-Browser\Application\brave.exe"),
        "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome",
    ]
    for c in cands:
        if c and os.path.isfile(c):
            return c
    try:   # Chromium de Playwright (déjà installé par NoctysAI)
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            path = p.chromium.executable_path
            if path and os.path.isfile(path):
                return path
    except Exception:
        pass
    return None


async def main():
    cfg = json.loads(sys.stdin.readline() or "{}")
    try:
        from browser_use import Agent, Browser, ChatOpenAI
    except Exception as e:  # noqa: BLE001
        emit({"type": "error", "error": f"browser-use n'est pas installé ({e}). Extensions → Navigateur IA → Installer."})
        return

    llm = ChatOpenAI(model=cfg["model"], base_url=cfg["base_url"], api_key=cfg.get("api_key") or "ollama")
    bkw = {"headless": bool(cfg.get("headless", True))}
    if cfg.get("user_data_dir"):
        bkw["user_data_dir"] = cfg["user_data_dir"]
    exe = cfg.get("executable_path") or find_browser()
    if exe:
        bkw["executable_path"] = exe
    try:
        browser = Browser("chromium", **bkw)
    except TypeError:
        browser = Browser(**bkw)

    step_no = {"n": 0}

    async def on_step(state, model_output, step):   # signature des versions récentes de browser-use
        step_no["n"] = step or step_no["n"] + 1
        goal, actions = "", []
        try:
            goal = getattr(getattr(model_output, "current_state", None), "next_goal", "") or getattr(model_output, "next_goal", "") or ""
            for a in (getattr(model_output, "action", None) or [])[:4]:
                d = a.model_dump(exclude_none=True) if hasattr(a, "model_dump") else dict(a)
                actions.append(next(iter(d.keys()), "action"))
        except Exception:
            pass
        emit({"type": "step", "n": step_no["n"], "url": getattr(state, "url", ""), "title": getattr(state, "title", ""),
              "goal": str(goal)[:300], "actions": actions, "screenshot": small_jpeg(getattr(state, "screenshot", None))})

    akw = {"task": cfg["task"] + RULES, "llm": llm, "browser": browser}
    if "use_vision" in cfg:
        akw["use_vision"] = bool(cfg["use_vision"])
    try:
        agent = Agent(**akw, register_new_step_callback=on_step)
    except TypeError:
        akw.pop("use_vision", None)
        try:
            agent = Agent(**akw, register_new_step_callback=on_step)
        except TypeError:
            agent = Agent(**akw)

    try:
        history = await agent.run(max_steps=int(cfg.get("max_steps") or 25))
        result = ""
        try:
            result = history.final_result() or ""
        except Exception:
            pass
        urls = []
        try:
            urls = [u for u in history.urls() if u]
        except Exception:
            pass
        ok = True
        try:
            ok = bool(history.is_done()) and not (hasattr(history, "is_successful") and history.is_successful() is False)
        except Exception:
            pass
        emit({"type": "done", "ok": ok, "result": result or "(aucun résultat final)", "urls": list(dict.fromkeys(urls))[:30],
              "steps": step_no["n"]})
    except Exception as e:  # noqa: BLE001
        emit({"type": "error", "error": f"{type(e).__name__} : {str(e)[:400]}"})
    finally:
        try:
            await browser.kill() if hasattr(browser, "kill") else await browser.close()
        except Exception:
            pass


if __name__ == "__main__":
    asyncio.run(main())
