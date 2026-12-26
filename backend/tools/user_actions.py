"""
Passage de main à l'utilisateur : quand l'IA tombe sur quelque chose qu'elle ne doit pas ou ne peut pas
faire elle-même (CAPTCHA, code reçu par SMS ou e-mail, carte bancaire, acceptation de conditions, choix
personnel...), elle appelle ask_user(message). Une carte apparaît dans l'interface (+ notification) ;
l'IA attend ta réponse ou ton clic sur « C'est fait », puis reprend exactement où elle en était.
"""
import asyncio
import time
import uuid


class UserActionHub:
    def __init__(self):
        self.pending: dict[str, dict] = {}
        self.broadcast = None  # async fn(event: dict) -> envoie à toutes les fenêtres ouvertes

    def list_pending(self) -> list[dict]:
        return [{k: v for k, v in item.items() if k != "future"} for item in self.pending.values()]

    async def request(self, message: str, kind: str = "action", vm_url: str | None = None,
                      timeout: float = 3600, title: str = "") -> str:
        """kind : « action » (à toi de jouer), « screen » (regarder l'écran), « envoi » (un e-mail), « service » (connecteur ou serveur MCP)."""
        from agent import REMOTE
        action_id = uuid.uuid4().hex[:10]
        loop = asyncio.get_running_loop()
        full, most = str(message), 20000 if kind in ("envoi", "service") else 2000      # ce qu'on valide doit pouvoir se lire en entier
        item = {"id": action_id, "message": full[:most] + (f"\n\n(et {len(full) - most} caractères de plus)" if len(full) > most else ""),
                "kind": kind, "title": title, "vm_url": vm_url,
                "level": REMOTE.get(), "created": time.time(), "future": loop.create_future()}
        self.pending[action_id] = item
        public = {k: v for k, v in item.items() if k != "future"}
        if self.broadcast:
            try:
                await self.broadcast({"type": "user_action", "payload": public})
            except Exception:
                pass
        try:
            answer = await asyncio.wait_for(item["future"], timeout=timeout)
        except asyncio.TimeoutError:
            return ("Pas de réponse de l'utilisateur après "
                    f"{int(timeout // 60)} min. Arrête-toi ici et résume où tu en es.")
        finally:
            self.pending.pop(action_id, None)
            if self.broadcast:
                try:
                    await self.broadcast({"type": "user_action_done", "payload": {"id": action_id}})
                except Exception:
                    pass
        if answer.get("cancelled"):
            return "L'utilisateur a refusé / annulé cette étape. Ne la force pas : propose une alternative ou arrête-toi."
        text = (answer.get("text") or "").strip()
        return "L'utilisateur a terminé." + (f" Sa réponse : {text}" if text else "") + \
            " Vérifie l'état (web_snapshot ou vm_look) avant de continuer."

    def resolve(self, action_id: str, text: str = "", cancelled: bool = False) -> bool:
        item = self.pending.get(action_id)
        if not item or item["future"].done():
            return False
        item["future"].set_result({"text": text, "cancelled": cancelled})
        return True
