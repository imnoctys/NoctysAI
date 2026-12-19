"""
Analyse d'images via un modèle multimodal local (ex : Qwen 3.6, qui lit aussi les images).
Nécessite d'avoir pullé un modèle de ce type et de l'avoir renseigné dans
config.yaml sous models.vision (sinon le modèle "general" est utilisé, ce qui
ne fonctionnera que s'il est lui-même multimodal).
"""
import base64
from pathlib import Path

import httpx


class VisionTools:
    def __init__(self, llm_client, workspace_dir: str):
        self.llm = llm_client
        self.workspace = Path(workspace_dir).resolve()

    def _load_image_b64(self, path_or_url: str) -> str:
        if path_or_url.startswith("http://") or path_or_url.startswith("https://"):
            resp = httpx.get(path_or_url, timeout=20)
            resp.raise_for_status()
            return base64.b64encode(resp.content).decode("utf-8")
        # sinon on considère que c'est un chemin relatif au workspace
        full = (self.workspace / path_or_url).resolve()
        if self.workspace not in full.parents and full != self.workspace:
            raise PermissionError("Chemin hors du workspace refusé.")
        return base64.b64encode(full.read_bytes()).decode("utf-8")

    async def read_image(self, path_or_url: str, question: str = "Décris cette image en détail.") -> str:
        try:
            image_b64 = self._load_image_b64(path_or_url)
        except Exception as e:
            return f"Erreur de lecture de l'image : {e}"
        try:
            return await self.llm.chat_with_images(question, [image_b64])
        except Exception as e:
            return (f"Erreur d'analyse vision : {e}. "
                    f"Vérifie que le modèle assigné au rôle « vision » (onglet Modèles) lit les images "
                    f"— c'est le cas de Qwen 3.6.")
