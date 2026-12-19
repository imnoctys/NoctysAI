"""
Programmes qui tournent longtemps (bot, serveur web, scraper, entraînement...), lancés par l'agent
dans sa sandbox sans limite de temps — contrairement à run_python/run_shell, coupés au bout de
`timeout_seconds`. L'agent (et toi, onglet Tâches) peut lire leurs logs et les arrêter à tout moment.

- Avec Docker : un conteneur par programme (étiqueté `local-agent-process`), qui continue de tourner
  même si le serveur de l'agent redémarre ; stop_all.bat les arrête tous.
- Sans Docker : un sous-processus local, logs dans workspace/_processus/<id>.log.
"""
import os
import re
import subprocess
import sys
import time
import uuid
from pathlib import Path

LABEL = "local-agent-process"


class ProcessManager:
    def __init__(self, shell_tools):
        self.sh = shell_tools
        self.logs_dir = Path(shell_tools.workspace_dir) / "_processus"
        self.local: dict[str, dict] = {}

    @staticmethod
    def _new_id(name: str) -> str:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:24] or "process"
        return f"{slug}-{uuid.uuid4().hex[:5]}"

    def start_process(self, command: str, name: str = "", port: int | None = None,
                      network: bool = True, cwd: str = ".") -> str:
        """Lance `command` en arrière-plan, sans limite de temps. `port` : rend un serveur accessible
        sur http://localhost:<port> depuis ton navigateur."""
        if not command.strip():
            return "Commande vide."
        pid = self._new_id(name or command.split()[0])
        try:
            workdir = self.sh._resolve_cwd(cwd)
        except PermissionError as e:
            return str(e)

        if self.sh.use_docker:
            rel = os.path.relpath(workdir, self.sh.workspace_dir).replace(os.sep, "/")
            try:
                self.sh.client.containers.run(
                    self.sh.image, ["bash", "-c", command],
                    name=f"agentproc-{pid}",
                    labels={LABEL: "1", "agent.name": name or pid, "agent.cmd": command[:300]},
                    volumes=self.sh._volumes(),
                    working_dir="/workspace" if rel == "." else f"/workspace/{rel}",
                    environment={"PYTHONPATH": "/packages", "PYTHONUNBUFFERED": "1"},
                    network_mode="bridge" if network else "none",
                    ports={f"{int(port)}/tcp": ("127.0.0.1", int(port))} if port else None,
                    mem_limit="2g",
                    detach=True,
                )
            except Exception as e:
                return f"Échec du lancement : {e}"
        else:
            self.logs_dir.mkdir(parents=True, exist_ok=True)
            log_path = self.logs_dir / f"{pid}.log"
            env = os.environ.copy()
            env["PYTHONPATH"] = self.sh.packages_dir + os.pathsep + env.get("PYTHONPATH", "")
            env["PYTHONUNBUFFERED"] = "1"
            log_file = open(log_path, "w", encoding="utf-8")
            kwargs = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if sys.platform == "win32" else {"start_new_session": True}
            proc = subprocess.Popen(command, shell=True, cwd=workdir, stdout=log_file,
                                    stderr=subprocess.STDOUT, env=env, **kwargs)
            self.local[pid] = {"proc": proc, "log": log_path, "name": name or pid, "cmd": command,
                               "started": time.time(), "log_file": log_file}

        msg = f"Programme lancé (id : {pid}). Suis-le avec process_logs(process_id=\"{pid}\")."
        if port:
            msg += f" Accessible sur http://localhost:{port}"
        return msg

    def process_logs(self, process_id: str, lines: int = 60) -> str:
        lines = max(1, min(int(lines), 500))
        if self.sh.use_docker and process_id not in self.local:
            try:
                c = self.sh.client.containers.get(f"agentproc-{process_id}")
            except Exception:
                return f"Programme introuvable : {process_id}"
            logs = c.logs(tail=lines).decode("utf-8", errors="replace")
            return f"[{c.status}]\n{logs or '(aucune sortie pour l’instant)'}"
        p = self.local.get(process_id)
        if not p:
            return f"Programme introuvable : {process_id}"
        p["log_file"].flush()
        text = p["log"].read_text(encoding="utf-8", errors="replace").splitlines()[-lines:]
        status = "en cours" if p["proc"].poll() is None else f"terminé (code {p['proc'].returncode})"
        return f"[{status}]\n" + ("\n".join(text) or "(aucune sortie pour l'instant)")

    def stop_process(self, process_id: str) -> str:
        if self.sh.use_docker and process_id not in self.local:
            try:
                self.sh.client.containers.get(f"agentproc-{process_id}").remove(force=True)
                return f"Programme {process_id} arrêté."
            except Exception:
                return f"Programme introuvable : {process_id}"
        p = self.local.pop(process_id, None)
        if not p:
            return f"Programme introuvable : {process_id}"
        proc = p["proc"]
        if proc.poll() is None:
            if sys.platform == "win32":
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True, timeout=30)
            else:
                import signal
                try:
                    os.killpg(proc.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
        p["log_file"].close()
        return f"Programme {process_id} arrêté."

    def list_processes(self) -> list[dict]:
        out = []
        if self.sh.use_docker:
            try:
                for c in self.sh.client.containers.list(all=True, filters={"label": LABEL}):
                    out.append({"id": c.name.removeprefix("agentproc-"), "name": c.labels.get("agent.name", ""),
                                "command": c.labels.get("agent.cmd", ""), "status": c.status})
            except Exception:
                pass
        for pid, p in self.local.items():
            running = p["proc"].poll() is None
            out.append({"id": pid, "name": p["name"], "command": p["cmd"],
                        "status": "running" if running else f"exited ({p['proc'].returncode})"})
        return out

    def stop_all(self):
        for p in list(self.list_processes()):
            self.stop_process(p["id"])
