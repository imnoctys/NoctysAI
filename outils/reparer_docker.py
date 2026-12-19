# -*- coding: utf-8 -*-
"""Réparation de Docker en ligne de commande (lancée par reparer_docker.bat).
Même moteur que le bouton « Réparer Docker » de l'interface : backend/tools/docker_doctor.py."""
import asyncio
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
from tools.docker_doctor import DockerDoctor  # noqa: E402

if os.name == "nt":
    os.system("")  # active les couleurs de la console
for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

C = {"ok": "\x1b[38;2;98;230;160m", "bad": "\x1b[38;2;248;113;113m", "dim": "\x1b[38;2;146;141;168m",
     "acc": "\x1b[38;2;189;129;252m", "warn": "\x1b[38;2;251;191;36m", "r": "\x1b[0m"}


def show_checks(d):
    for c in d["checks"]:
        mark = (C["ok"] + "  ✓ ") if c["ok"] else (C["dim"] + "  ? ") if c["ok"] is None else (C["bad"] + "  ✕ ")
        print(f"{mark}{c['label']:<34}{C['r']}{C['dim']}{c['detail']}{C['r']}")
        if not c["ok"] and c["fix"]:
            print(f"      {C['dim']}{c['fix']}{C['r']}")


async def main():
    doc = DockerDoctor(ROOT)
    args = sys.argv[1:]
    print(f"\n  {C['acc']}Réparer Docker{C['r']}  {C['dim']}sandbox et bureau virtuel de l'IA{C['r']}\n")
    d = await asyncio.to_thread(doc.diagnose)
    show_checks(d)
    mode = "repair"
    if "--reinstaller" in args:
        mode = "reinstall"
    elif "--desinstaller" in args:
        mode = "uninstall"
    elif d["ok"]:
        print(f"\n  {C['ok']}Tout va bien : rien à réparer.{C['r']}\n")
        return 0
    if mode == "repair":
        print(f"\n  {C['acc']}Réparation…{C['r']}\n")
        task = asyncio.create_task(doc.repair())
    else:
        what = "Réinstallation de zéro" if mode == "reinstall" else "Désinstallation"
        print(f"\n  {C['warn']}{what} de Docker Desktop : Windows va demander ton autorisation.{C['r']}\n")
        task = asyncio.create_task(doc.reinstall(remove_data=True, reinstall=mode == "reinstall"))
    seen, live = {}, False
    while not task.done():
        for i, s in enumerate(doc.job.get("steps", [])):
            key = (s["status"], s.get("detail", ""))
            if seen.get(i) == key:
                continue
            first = i not in seen or seen[i][0] != s["status"]
            seen[i] = key
            col = C["ok"] if s["status"] == "ok" else C["bad"] if s["status"] == "fail" else C["dim"]
            mark = "✓" if s["status"] == "ok" else "✕" if s["status"] == "fail" else "…"
            text = f"  {col}{mark} {s['label']}{C['r']}  {C['dim']}{s.get('detail', '')}{C['r']}"
            if s["status"] == "run":
                # Étape en cours : la même ligne se réécrit (compte à rebours, étape de construction)
                print(("\n" if live and first else "") + "\r" + text + "\x1b[K", end="", flush=True)
                live = True
            else:
                print(("\r" if live else "") + text + "\x1b[K")
                live = False
        await asyncio.sleep(1)
    if live:
        print()
    job = task.result()
    for a in job.get("advice", []):
        print(f"\n  {C['warn']}{a}{C['r']}")
    ok = job["status"] == "done"
    print(f"\n  {(C['ok'] + 'Docker est prêt.') if ok else (C['bad'] + 'Pas encore réglé : suis les conseils ci-dessus.')}{C['r']}\n")
    return 0 if ok else 1


if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main()))
    except KeyboardInterrupt:
        sys.exit(2)
