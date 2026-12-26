"""Mise à jour depuis GitHub, avec une fausse publication « v9.9 » : trouvée toute seule, encore installable plus tard, empreinte vérifiée,
et pas remise d'office après un retour en arrière. Aucun accès à Internet.

  python outils/essai_publication.py
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import shutil
import sys
import tempfile
import time
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
root = Path(tempfile.mkdtemp()) / "NoctysAI"
home = root.parent / "maison"
(home / "Downloads").mkdir(parents=True)
for d in ("backend", "legal", "static"):
    shutil.copytree(HERE / d, root / d, ignore=shutil.ignore_patterns("__pycache__"))
for f in ("VERSION", "RELEASE", "config.yaml", "README.md"):
    shutil.copy(HERE / f, root / f)
os.environ.update(HOME=str(home), USERPROFILE=str(home), NOCTYS_HOME=str(home / ".noctysai"))
os.chdir(root / "backend")
sys.path.insert(0, str(root / "backend"))
import main as M  # noqa: E402

NEW, good, missed, asked, offline = "2099.01.01", 0, 0, [], [True]
buf = io.BytesIO()
with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
    z.writestr("NoctysAI/VERSION", NEW)
    z.writestr("NoctysAI/backend/main.py", "print('nouvelle version')\n" + "#" * 60000)
ZIP = buf.getvalue()
SHA = [hashlib.sha256(ZIP).hexdigest()]


def t(name, ok, why=""):
    global good, missed
    good, missed = good + bool(ok), missed + (not ok)
    print(("OK   " if ok else "RATÉ ") + name + ("" if ok else f"  {str(why)[:300]}"), flush=True)


class Reply:
    status_code = 200

    def __init__(self, data):
        self.content = data

    @property
    def text(self):
        return self.content.decode()

    def json(self):
        return json.loads(self.content)

    def raise_for_status(self):
        pass

    async def aiter_bytes(self, n=65536):
        for i in range(0, len(self.content), n):
            yield self.content[i:i + n]

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        pass


def serve(url):
    asked.append(url)
    if offline[0]:
        raise RuntimeError("hors ligne")
    if url.endswith("/releases/latest"):
        names = (f"NoctysAI-{NEW}.zip", f"NoctysAI-{NEW}.zip.sha256")
        return Reply(json.dumps({"tag_name": "v9.9", "name": "NoctysAI v9.9", "body": "- du nouveau",
                                 "assets": [{"name": n, "size": len(ZIP), "browser_download_url": "https://github.com/x/" + n} for n in names]}).encode())
    return Reply(f"{SHA[0]}  NoctysAI-{NEW}.zip\n".encode()) if url.endswith(".sha256") else Reply(ZIP)


class Client:
    def __init__(self, *a, **k):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        pass

    async def get(self, url, **k):
        return serve(url)

    def stream(self, method, url, **k):
        return serve(url)


class UI:
    headers = {"x-agent-ui": "1"}


M.httpx = type("FauxHttpx", (), {"AsyncClient": Client})()


async def main():
    f = await M._look_for_update()
    t("hors ligne : rien, et nouvel essai dans 15 minutes", f is None and 800 < M.updates.online_next - time.time() < 1000, f)
    offline[0], M.updates.online_next = False, 0
    f = await M._look_for_update()
    t("« v9.9 » trouvée toute seule, par son numéro daté", f and f["version"] == NEW and f["source"] == "github", f)
    n, again, page = len(asked), await M._look_for_update(), await M.update_scan()
    t("encore proposée plus tard, sans redemander à GitHub", again and page["found"] and len(asked) == n, (again, page["found"]))
    got = []
    M._fast_update = lambda p: got.append(Path(p)) or {"ok": True}
    r = await M.update_install_found(UI())
    t("« Installer » télécharge le zip et vérifie son empreinte", r.get("ok") and got and got[0].read_bytes() == ZIP, r)
    got.clear()
    SHA[0] = "0" * 64
    r = await M.update_install_found(UI())
    t("empreinte fausse : rien n'est installé", not got and r.get("error"), r)
    (root / "_mises_a_jour").mkdir(exist_ok=True)
    (root / "_mises_a_jour" / "derniere.json").write_text(json.dumps({"mode": "retour", "from": NEW, "version": M.updates.current()}), encoding="utf-8")
    t("après un retour en arrière, elle n'est pas remise d'office", await M._look_for_update() is None)


asyncio.run(main())
print(f"publication : {good} bons, {missed} ratés", flush=True)
os._exit(1 if missed else 0)
