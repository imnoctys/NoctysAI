"""Ce que tu écoutes, et une anecdote dessus.

1. Windows donne le titre/artiste en cours (Spotify, YouTube dans le navigateur, Deezer, Apple Music…) via ses
   « contrôles multimédias » (paquet winrt facultatif). Rien n'est écouté ni enregistré.
2. Sinon : le titre des fenêtres (Spotify « Artiste - Titre », « … - YouTube », Deezer…).
3. L'interface peut aussi pousser le morceau (Spotify Web).
Anecdote : recherche web puis l'IA en tire UNE anecdote courte et vraie, sans jamais citer les paroles.
"""
from __future__ import annotations

import asyncio
import re
import sys
import time

TITLE_PATTERNS = [
    (re.compile(r"spotify", re.I), re.compile(r"^(?P<artist>.+?) - (?P<title>.+)$")),
    (re.compile(r"chrome|msedge|firefox|brave|opera", re.I), re.compile(r"^(?:\(\d+\)\s*)?(?P<title>.+?) - YouTube(?: Music)?\b")),
    (re.compile(r"deezer", re.I), re.compile(r"^(?P<title>.+?) - (?P<artist>.+?) - Deezer")),
    (re.compile(r"chrome|msedge|firefox|brave|opera", re.I), re.compile(r"^(?P<title>.+?) - (?P<artist>.+?) - Deezer")),
    (re.compile(r"soundcloud|chrome|msedge|firefox", re.I), re.compile(r"^(?P<title>.+?) by (?P<artist>.+?) \| SoundCloud")),
]
NOT_MUSIC = re.compile(r"^(spotify( premium| free)?|youtube|deezer)$", re.I)


def from_windows_titles(windows: list) -> dict | None:
    for w in windows:
        t, app = w.get("title", ""), w.get("app", "")
        if NOT_MUSIC.match(t.strip()):
            continue
        for app_rx, rx in TITLE_PATTERNS:
            if app_rx.search(app) or app_rx.search(t):
                m = rx.search(t)
                if m:
                    d = m.groupdict()
                    title = re.sub(r"\s*[\(\[](official|clip|lyrics?|audio|video|hd|4k)[^\)\]]*[\)\]]", "", d.get("title", ""), flags=re.I).strip()
                    artist = (d.get("artist") or "").strip()
                    if " - " in title and not artist:
                        artist, title = [x.strip() for x in title.split(" - ", 1)]
                    if title:
                        return {"title": title, "artist": artist, "app": app or "navigateur", "source": "fenetre", "playing": True}
    return None


async def from_smtc() -> dict | None:
    if sys.platform != "win32":
        return None
    try:
        from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as M  # type: ignore
    except Exception:
        return None
    try:
        mgr = await M.request_async()
        s = mgr.get_current_session()
        if not s:
            return None
        p = await s.try_get_media_properties_async()
        info = s.get_playback_info()
        playing = int(getattr(info, "playback_status", 0)) == 4
        if not p.title:
            return None
        return {"title": p.title, "artist": p.artist or p.album_artist or "", "album": p.album_title or "",
                "app": s.source_app_user_model_id or "", "source": "windows", "playing": playing}
    except Exception:
        return None


class MusicNow:
    def __init__(self, windows_fn=None):
        self.windows_fn = windows_fn or (lambda: [])
        self.pushed = None
        self.facts = {}           # clé morceau -> anecdote
        self.last = None

    def push(self, d: dict) -> dict:
        if d.get("title"):
            self.pushed = {"title": str(d["title"])[:200], "artist": str(d.get("artist", ""))[:200], "app": str(d.get("app", "Spotify"))[:40],
                           "source": "interface", "playing": d.get("playing", True) is not False, "t": time.time()}
        else:
            self.pushed = None
        return {"ok": True}

    async def playing(self) -> bool:
        """De la musique passe-t-elle ? Sans toucher à la mémoire du morceau en cours (nouvel artiste, anecdotes)."""
        cur = await from_smtc()
        if not cur:
            try:
                cur = from_windows_titles(self.windows_fn())
            except Exception:
                cur = None
        return bool(cur and cur.get("playing"))

    async def now(self) -> dict:
        cur = await from_smtc()
        if not cur and self.pushed and time.time() - self.pushed["t"] < 120:
            cur = self.pushed
        if not cur:
            try:
                cur = from_windows_titles(self.windows_fn())
            except Exception:
                cur = None
        if cur:
            cur["key"] = (cur.get("artist", "") + "|" + cur["title"]).lower()
            cur["new_artist"] = bool(self.last and self.last.get("artist") and cur.get("artist") and self.last["artist"].lower() != cur["artist"].lower())
            self.last = cur
        return cur or {"playing": False}

    async def fact(self, title: str, artist: str, llm=None, search=None, verify: bool = True) -> dict:
        key = (artist + "|" + title).lower()
        if key in self.facts:
            return {"fact": self.facts[key], "cached": True}
        snippets = ""
        if verify and search:
            try:
                q = f"{artist} {title} histoire chanson anecdote enregistrement" if artist else f"{title} chanson histoire anecdote"
                snippets = await asyncio.to_thread(search, q, 5) if not asyncio.iscoroutinefunction(search) else await search(q, 5)
                snippets = str(snippets)[:3500]
            except Exception:
                snippets = ""
        if verify and not snippets:
            return {"fact": "", "reason": "Pas de source trouvée : pas d'anecdote plutôt qu'une invention."}
        if not llm:
            return {"fact": "", "reason": "Modèle indisponible."}
        prompt = ("Morceau écouté : « " + title + " »" + (f" de {artist}" if artist else "") + ".\n"
                  + (f"Extraits de recherche web :\n{snippets}\n\n" if snippets else "")
                  + "Écris UNE anecdote courte (1 ou 2 phrases), vraie et surprenante sur ce morceau ou son artiste, en français, "
                    "qui commence par « Tu savais que ». "
                  + ("Utilise UNIQUEMENT ce que disent les extraits. " if snippets else "")
                  + "Ne cite jamais les paroles. Si tu n'es pas sûr, réponds exactement RIEN.")
        try:
            txt = await asyncio.wait_for(llm(prompt), 40)
        except Exception as e:
            return {"fact": "", "reason": f"Modèle indisponible ({type(e).__name__})."}
        txt = (txt or "").strip().strip('"« »').strip()
        if not txt or txt.upper().startswith("RIEN") or len(txt) < 20:
            return {"fact": ""}
        txt = txt.split("\n")[0][:400]
        if not txt.lower().startswith("tu savais"):
            txt = "Tu savais que " + txt[0].lower() + txt[1:]
        self.facts[key] = txt
        return {"fact": txt}
