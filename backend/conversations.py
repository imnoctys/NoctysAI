"""
Historique de conversations persistant. Avant, tout se perdait au redémarrage du serveur
(ce qui arrive notamment après une auto-modification). Maintenant, chaque conversation est
un fichier JSON dans conversations/, et on peut en avoir plusieurs, en changer, les renommer
(automatiquement, d'après le premier message), les supprimer.

Garde de toutes les conversations : rien n'est perdu par erreur.
- Écriture atomique (fichier temporaire puis remplacement) : une coupure ne corrompt jamais une conversation.
- Supprimer = mettre à la corbeille (_corbeille/), restaurable 30 jours.
- Archiver = cacher de la liste sans rien supprimer.
- Avant chaque modification qui retire des messages (régénérer, modifier un ancien message, restaurer),
  une version est gardée (_versions/<id>/), 30 versions par conversation.
"""
import contextvars
import json
import os
import time
import uuid
from pathlib import Path

TRASH_DAYS = 30
MAX_VERSIONS = 30
# Conversation suivie ici et maintenant. Une réponse en cours reste dans SA conversation même si tu en ouvres une autre pendant ce temps,
# et chaque téléphone relié a la sienne sans déplacer celle du PC. Vide : la conversation affichée sur le PC.
HERE: contextvars.ContextVar[str] = contextvars.ContextVar("noctys_conversation", default="")


class ConversationStore:
    def __init__(self, store_dir: str):
        self.dir = Path(store_dir)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.trash = self.dir / "_corbeille"
        self.versions_dir = self.dir / "_versions"
        self.shown = None
        try:
            self.purge_trash(older_than_days=TRASH_DAYS)
        except Exception:
            pass
        self._ensure_current()

    @property
    def current_id(self) -> str | None:
        return HERE.get() or self.shown

    @current_id.setter
    def current_id(self, conv_id: str | None):
        if HERE.get():
            HERE.set(conv_id or "")
        else:
            self.shown = conv_id

    def exists(self, conv_id: str) -> bool:
        return bool(conv_id) and self._path(conv_id).is_file()

    def _path(self, conv_id: str) -> Path:
        return self.dir / f"{conv_id}.json"

    def _ensure_current(self):
        convs = self.list_conversations()
        if convs:
            self.current_id = convs[0]["id"]
        else:
            self.current_id = self.create_conversation()["id"]

    @staticmethod
    def _write(path: Path, data: dict):
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, path)

    def list_conversations(self, archived: bool | None = False) -> list[dict]:
        """archived=False : la liste normale ; True : seulement les archivées ; None : toutes."""
        convs = []
        for f in self.dir.glob("*.json"):
            try:
                data = json.loads(f.read_text(encoding="utf-8"))
                if archived is not None and bool(data.get("archived")) != archived:
                    continue
                convs.append({
                    "id": data["id"],
                    "title": data.get("title", "Conversation"),
                    "updated_at": data.get("updated_at", 0),
                    "pinned": bool(data.get("pinned")),
                    "project": data.get("project") or None,
                    "archived": bool(data.get("archived")),
                    "messages": len(data.get("messages", [])),
                })
            except Exception:
                continue
        convs.sort(key=lambda c: c["updated_at"], reverse=True)
        return convs

    def create_conversation(self, title: str | None = None, project: str | None = None) -> dict:
        conv_id = str(uuid.uuid4())[:8]
        data = {
            "id": conv_id,
            "project": project or None,
            "title": title or "Nouvelle conversation",
            "messages": [],
            "created_at": time.time(),
            "updated_at": time.time(),
        }
        self._save(data)
        self.current_id = conv_id
        return data

    def _save(self, data: dict):
        data["updated_at"] = time.time()
        self._write(self._path(data["id"]), data)

    def _load(self, conv_id: str) -> dict | None:
        path = self._path(conv_id)
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return None

    def get_messages(self, conv_id: str | None = None) -> list[dict]:
        data = self._load(conv_id or self.current_id)
        return data.get("messages", []) if data else []

    def append_message(self, role: str, content: str, conv_id: str | None = None):
        conv_id = conv_id or self.current_id
        data = self._load(conv_id)
        if not data:
            return
        data["messages"].append({"role": role, "content": content, "ts": round(time.time())})
        if data.get("title") in (None, "Nouvelle conversation") and role == "user":
            data["title"] = content[:40] + ("…" if len(content) > 40 else "")
        self._save(data)

    def get_summary_state(self, conv_id: str | None = None) -> tuple[str, int]:
        """Résumé des anciens messages + index à partir duquel l'historique n'est pas encore résumé."""
        data = self._load(conv_id or self.current_id) or {}
        return data.get("summary", ""), data.get("summarized_upto", 0)

    def set_summary_state(self, summary: str, upto: int, conv_id: str | None = None):
        conv_id = conv_id or self.current_id
        data = self._load(conv_id)
        if not data:
            return
        data["summary"] = summary
        data["summarized_upto"] = upto
        self._save(data)

    def pop_last_exchange(self, conv_id: str | None = None) -> str | None:
        """Retire la dernière question et ce qui a suivi, et renvoie la question (pour régénérer)."""
        conv_id = conv_id or self.current_id
        data = self._load(conv_id)
        if not data:
            return None
        if any(m.get("role") == "user" for m in data["messages"]):
            self._snapshot(data, "régénération")
        msgs = data["messages"]
        while msgs and msgs[-1]["role"] != "user":
            msgs.pop()
        if not msgs:
            return None
        question = msgs.pop()["content"]
        data["summarized_upto"] = min(data.get("summarized_upto", 0), len(msgs))
        self._save(data)
        return question

    def truncate_at_user(self, index: int, conv_id: str | None = None, expect: str | None = None) -> bool:
        """Coupe la conversation juste avant le n-ième message de l'utilisateur (0 = le premier) :
        sert à modifier un ancien message et à repartir de là. Si `expect` est donné et que le n-ième
        message ne correspond pas, on prend le dernier message de l'utilisateur qui a exactement ce texte."""
        conv_id = conv_id or self.current_id
        data = self._load(conv_id)
        if not data:
            return False
        msgs = data["messages"]
        users = [i for i, m in enumerate(msgs) if m.get("role") == "user"]
        target = users[index] if 0 <= index < len(users) else None
        if expect is not None:
            exp = expect.strip()
            if target is None or msgs[target].get("content", "").strip() != exp:
                same = [i for i in users if msgs[i].get("content", "").strip() == exp]
                target = same[-1] if same else (target if target is not None and not exp else None)
        seen = -1
        for i, m in enumerate(msgs):
            if m.get("role") == "user":
                seen += 1
                if i == target:
                    self._snapshot(data, "modification d'un message")
                    data["messages"] = msgs[:i]
                    if i <= data.get("summarized_upto", 0):
                        # le résumé couvrait des messages retirés : on le refera au besoin
                        data["summary"], data["summarized_upto"] = "", 0
                    self._save(data)
                    return True
        return False

    def search(self, query: str, limit: int = 40) -> list[dict]:
        """Recherche plein texte dans toutes les conversations (titres et messages), avec un extrait."""
        import unicodedata
        def fold(t):
            return unicodedata.normalize("NFKD", str(t).lower()).encode("ascii", "ignore").decode()
        q = fold(query).strip()
        if len(q) < 2:
            return []
        terms = q.split()
        out = []
        for meta in self.list_conversations():
            data = self._load(meta["id"])
            if not data:
                continue
            title = data.get("title", "")
            best = None
            for i, m in enumerate(data.get("messages", [])):
                text = str(m.get("content", ""))
                ft = fold(text)
                if all(t in ft for t in terms):
                    pos = ft.find(terms[0])
                    a = max(0, pos - 60)
                    snippet = ("…" if a else "") + text[a:pos + 140].replace("\n", " ") + ("…" if pos + 140 < len(text) else "")
                    best = {"index": i, "role": m.get("role"), "snippet": snippet}
                    break
            if best or all(t in fold(title) for t in terms):
                out.append({"id": meta["id"], "title": title, "updated_at": meta.get("updated_at"),
                            "match": best or {"index": 0, "role": "title", "snippet": title}})
            if len(out) >= limit:
                break
        return out

    def current_project(self) -> str | None:
        data = self._load(self.current_id) if self.current_id else None
        return (data or {}).get("project") or None

    def update_meta(self, conv_id: str, title: str | None = None, pinned: bool | None = None, project=False,
                    archived: bool | None = None) -> bool:
        data = self._load(conv_id)
        if not data:
            return False
        if project is not False:
            data["project"] = project or None
        if title is not None and title.strip():
            data["title"] = title.strip()[:120]
        if pinned is not None:
            data["pinned"] = bool(pinned)
        if archived is not None:
            data["archived"] = bool(archived)
        # écrit sans toucher à la date : renommer ou épingler ne fait pas remonter la conversation
        self._write(self._path(data["id"]), data)
        if archived and self.current_id == conv_id:
            self._ensure_current()
        return True

    def switch(self, conv_id: str) -> bool:
        if not self._path(conv_id).exists():
            return False
        self.current_id = conv_id
        return True

    def delete(self, conv_id: str) -> bool:
        """Met la conversation à la corbeille (restaurable TRASH_DAYS jours)."""
        data = self._load(conv_id)
        if not data:
            return False
        data["deleted_at"] = time.time()
        self._write(self.trash / f"{conv_id}.json", data)
        self._path(conv_id).unlink()
        if self.current_id == conv_id:
            self._ensure_current()
        return True

    # ---------- Corbeille ----------
    def trash_list(self) -> list[dict]:
        out = []
        for f in self.trash.glob("*.json") if self.trash.exists() else []:
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
            except Exception:
                continue
            left = TRASH_DAYS - (time.time() - d.get("deleted_at", time.time())) / 86400
            out.append({"id": d.get("id", f.stem), "title": d.get("title", "Conversation"), "messages": len(d.get("messages", [])),
                        "deleted_at": d.get("deleted_at", 0), "days_left": max(0, int(left + 0.999))})
        return sorted(out, key=lambda c: -c["deleted_at"])

    def restore(self, conv_id: str) -> bool:
        src = self.trash / f"{conv_id}.json"
        if not src.exists() or "/" in conv_id or "\\" in conv_id:
            return False
        data = json.loads(src.read_text(encoding="utf-8"))
        data.pop("deleted_at", None)
        if self._path(conv_id).exists():        # même identifiant repris entre-temps : nouvel identifiant
            data["id"] = conv_id = str(uuid.uuid4())[:8]
        self._write(self._path(conv_id), data)
        src.unlink()
        return True

    def purge_trash(self, conv_id: str | None = None, older_than_days: float | None = None) -> int:
        """Supprime définitivement : une conversation de la corbeille, celles plus vieilles que N jours, ou tout."""
        n = 0
        for f in self.trash.glob("*.json") if self.trash.exists() else []:
            if conv_id and f.stem != conv_id:
                continue
            if older_than_days is not None:
                try:
                    if time.time() - json.loads(f.read_text(encoding="utf-8")).get("deleted_at", time.time()) < older_than_days * 86400:
                        continue
                except Exception:
                    continue
            f.unlink()
            n += 1
            vd = self.versions_dir / f.stem
            if vd.exists():
                for v in vd.glob("*.json"):
                    v.unlink()
                vd.rmdir()
        return n

    # ---------- Versions ----------
    def _snapshot(self, data: dict, reason: str):
        try:
            vd = self.versions_dir / data["id"]
            vd.mkdir(parents=True, exist_ok=True)
            ts = time.time()
            self._write(vd / f"{int(ts * 1000)}.json", {"saved_at": ts, "reason": reason, "data": data})
            for old in sorted(vd.glob("*.json"))[:-MAX_VERSIONS]:
                old.unlink()
        except Exception:
            pass

    def versions(self, conv_id: str) -> list[dict]:
        vd = self.versions_dir / conv_id
        out = []
        for f in sorted(vd.glob("*.json"), reverse=True) if vd.exists() else []:
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
            except Exception:
                continue
            msgs = d.get("data", {}).get("messages", [])
            last = next((m.get("content", "") for m in reversed(msgs) if m.get("role") == "user"), "")
            out.append({"vid": f.stem, "saved_at": d.get("saved_at", 0), "reason": d.get("reason", ""),
                        "messages": len(msgs), "last_question": last[:120]})
        return out

    def restore_version(self, conv_id: str, vid: str) -> bool:
        f = self.versions_dir / conv_id / f"{vid}.json"
        if not vid.isdigit() or not f.exists():
            return False
        old = json.loads(f.read_text(encoding="utf-8")).get("data")
        cur = self._load(conv_id)
        if not old:
            return False
        if cur:
            self._snapshot(cur, "avant restauration")
        old["id"] = conv_id
        old.pop("deleted_at", None)
        self._save(old)
        return True

    def all_data(self, include_trash: bool = False) -> list[dict]:
        out = []
        dirs = [self.dir] + ([self.trash] if include_trash and self.trash.exists() else [])
        for d in dirs:
            for f in d.glob("*.json"):
                try:
                    out.append(json.loads(f.read_text(encoding="utf-8")))
                except Exception:
                    continue
        return out
