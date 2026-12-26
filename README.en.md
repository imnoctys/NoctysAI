# NoctysAI 2.0 — a local, uncensored AI agent with a desktop companion

**[Version française](README.md)**

NoctysAI is a Windows app that runs an AI agent **entirely on your PC** through [Ollama](https://ollama.com). It chats, codes, searches the web, remembers, sees images, speaks, and can live on your desktop as a 3D character. Nothing leaves your machine unless you ask for a web search or connect an online API yourself.

> **Built with Claude, prompted by imnoctys (Discord: imnoctys).** NoctysAI was entirely written by Claude, Anthropic's AI, from imnoctys's prompts; imnoctys designed the project, chose every feature and tested it. Independent project, not affiliated with Anthropic. See [legal/CREDITS.md](legal/CREDITS.md).

## What it does

- **Agent with tools**: files, sandboxed code execution (Docker or restricted mode), web search and browsing, long-term memory, image understanding, image generation, a virtual machine, scheduled tasks and routines.
- **NoctysIA model family, uncensored**: 18 models named `noctysia:<type>-<size>`. They cover general models from 0.8B to 120B parameters plus Vision, Code, Think and Roleplay. All are built on "abliterated" open models and tuned for your GPU. Install them in one click from *Models → NoctysIA family*.
- **AI Marketplace**: browse thousands of Hugging Face GGUF models by category, sorted by trending or downloads and filtered to what fits your GPU. Install one as is, or turn it into a NoctysIA model.
- **Your PC from your phone**: live screen with sound, touch to click, keyboard, apps, music, files and your AI, from any phone browser. Pair with a QR code. End-to-end encrypted, no server in between, bank and password windows stay hidden, and a banner shows on the PC while a phone is watching. Away from home, it works over [Tailscale](https://tailscale.com).
- **Desktop companion**: a VRoid/VRM character that walks across your windows and screens. It talks with emotions and 20 personality archetypes, and reacts to your music. It can listen (off by default; wake word or push-to-talk, recognizes your voice, transcribed on your PC) and perform a fixed list of safe PC actions, which it announces or asks you to confirm.
- **Scenes and power timer**: Movie, Game, Work, Good night or your own, in one tap on the PC, on the phone or by asking the AI.
- **“Look at my screen”**: with your approval, the AI takes one picture of your screen and helps with what is on it. Bank and password windows are blacked out.
- **Every conversation is kept**: 30-day trash, archives, a version saved before each regeneration or edit, and full export/import.
- **Safety**:
  - automatic backups and an encrypted vault for secrets (never shown to the AI);
  - guest mode, audit log and a kill switch;
  - automatic rollback if an update fails to start.
- **Looks**: about 100 dark themes, with a live preview on hover, around 45 animated backgrounds (canvas, some in 3D), reactive themes and a full theme editor.

## Requirements

- Windows 10/11, Python 3.10+.
- An NVIDIA GPU is recommended. On 16 GB of VRAM, NoctysAI picks models that stay fully on the card. Smaller cards get smaller models.
- 16 GB of RAM or more.

## Install

1. Download **Setup-NoctysAI-….exe** from the latest release and run it. It installs what is missing (Python, Ollama), picks a model for your hardware, and creates the desktop shortcut.
2. With the `.zip` instead: extract it and run **NoctysAI.exe**.
3. Optional: **`Modeles_sans_filtre.bat`** installs the Noctys family that fits your GPU.

Updates install from the in-app banner and keep your data (`memory/`, `conversations/`, `workspace/`).

## Uncensored models: what that means

The Noctys models answer adult, dark or controversial topics directly, without moralizing. Two limits are kept on purpose: no help with weapons capable of mass casualties, and no sexual content involving minors. You are responsible for using NoctysAI lawfully.

## Third-party content

One starter character is included (pixiv Inc. sample, redistribution allowed, see `legal/CREDITS.md`). Other 3D models, animations and voices are **not** included. They come from their creators (VRoid Hub, BOOTH, Mixamo…) under their own licenses, and the marketplace shows each one. The base language models belong to their authors (Qwen, Google Gemma, DeepSeek) and to the abliterated versions by huihui-ai.

## Development

- Backend: FastAPI (`backend/main.py`), Ollama client, tools in `backend/tools/`.
- Frontend: vanilla JS and CSS in `static/`. No build step.
- Checks: `python outils/verifier_depot.py` (startup routes, code order, secret scan). They run on every push through GitHub Actions.

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
