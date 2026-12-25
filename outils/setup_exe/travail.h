// NoctysAI.exe : ce qui se passe derrière la fenêtre (installation, mise à jour, désinstallation, lancement).
#pragma once
#include "base.h"

struct Step { string key; wstring title, detail, status; int took = 0; };       // status : pending, run, ok, warn, skip, fail
enum Phase { IDLE, RUNNING, OK, FAILED, CANCELLED };
struct Shared { CRITICAL_SECTION cs; vector<Step> steps; double overall = 0; bool indet = false; wstring title, label, eta, error, log; Phase phase = IDLE; };
extern Shared g; extern HWND g_wnd;
struct Lock { Lock() { EnterCriticalSection(&g.cs); } ~Lock() { LeaveCriticalSection(&g.cs); } };
inline void Ping() { PostMessageW(g_wnd, WM_APP + 1, 0, 0); }

struct Model { wstring name, title, variant, fit; double size = 0; bool unc = false, best = false, tight = false; };
struct Choice {
    wstring dir, source;                // source : dossier déjà extrait (« Setup-NoctysAI ») ; vide = paquet collé au Setup
    Model model; bool desktop = true, autostart = false, background = false, dev = false, docker = false, noctys = false, keep = true;
};
extern Choice C; extern Zip g_zip; extern int g_port; extern string g_token;

inline void SetStep(size_t i, const wchar_t *status, const wstring &detail = L"") { { Lock l; if (i < g.steps.size()) { g.steps[i].status = status; if (!detail.empty()) g.steps[i].detail = detail; if (!wcscmp(status, L"run")) g.title = g.steps[i].title; } } Ping(); }
inline void Say(const wstring &label, double overall = -1, const wstring &eta = L"") { { Lock l; g.label = label; g.eta = eta; if (overall >= 0) g.overall = overall; } Ping(); }
inline void Finish(Phase p, const wstring &err = L"") { { Lock l; if (g_cancel) p = CANCELLED; g.phase = p; g.error = err; g.indet = false; if (p == OK) g.overall = 1; } Log(p == OK ? L"terminé" : L"arrêt : " + err); Ping(); }

inline bool Unpack(const wstring &dir, double from, double to, wstring &err) {
    size_t i = 0; const string pre = "NoctysAI/";
    for (auto &e : g_zip.ents) {
        if (g_cancel) return false;
        i++; if (e.name.compare(0, pre.size(), pre) || e.name.size() == pre.size()) continue;
        string rel = e.name.substr(pre.size());
        if (rel.find("..") != string::npos || rel.find(':') != string::npos || rel[0] == '/' || rel[0] == '\\') continue;
        wstring w = W(rel); for (auto &c : w) if (c == L'/') c = L'\\';
        wstring p = dir + L"\\" + w; if (rel.back() == '/') { p.pop_back(); MakeDirs(p); continue; }
        string data; if (!g_zip.read(e, data)) { err = L"Le Setup est abîmé (" + w + L"). Télécharge-le à nouveau."; return false; }
        if (!MakeDirs(Parent(p)) || !WriteAll(p, data.data(), data.size())) { err = L"Impossible d'écrire « " + w + L" ». Le disque est peut-être plein, ou le fichier est utilisé par un autre programme."; return false; }
        if (i % 6 == 0) Say(w, from + (to - from) * i / g_zip.ents.size());
    }
    return true;
}
inline bool GetPython(wstring &py, wstring &err) {
    py = FindPython(); if (!py.empty()) return true;
    wstring bin = Env(L"USERPROFILE") + L"\\.local\\bin", uv = bin + L"\\uv.exe";
    if (!Exists(uv)) { wstring f = FindExe(L"uv"); if (!f.empty()) uv = f; }
    if (!Exists(uv)) {
        string z; Zip a;
        bool ok = Download(L"github.com", L"/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip", z, [](double d, double t) { Say(L"uv : " + Num(d / 1e6, 0) + (t > 0 ? L" / " + Num(t / 1e6, 0) : L"") + L" Mo"); return !g_cancel; }) && a.open((const u8 *)z.data(), z.size());
        if (ok) { MakeDirs(bin); for (auto &e : a.ents) { size_t k = e.name.find_last_of('/'); string b = k == string::npos ? e.name : e.name.substr(k + 1), d; if ((b == "uv.exe" || b == "uvx.exe") && a.read(e, d)) WriteAll(bin + L"\\" + W(b), d.data(), d.size()); } }
        if (!Exists(uv) && !g_cancel) {
            Say(L"Installation par winget"); auto l = [](wstring) {};
            Exec(L"winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements --silent --disable-interactivity", L"", l, 600000);
            py = FindPython(); if (!py.empty()) return true;
        }
    }
    if (Exists(uv) && !g_cancel) { Say(L"Python 3.12"); Exec(L"\"" + uv + L"\" python install 3.12", L"", [](wstring l) { Say(l); }, 900000); py = FindPython(); }
    if (py.empty()) err = L"Python n'a pas pu s'installer. Vérifie ta connexion Internet, puis réessaie. Sinon, installe Python 3.12 depuis python.org.";
    return !py.empty();
}
inline void StopEngine() { string o; if (g_port) HttpLocal(g_port, "POST", "/api/quit", "{\"token\":" + Q(g_token) + "}", o); g_port = 0; }

inline DWORD WINAPI InstallThread(void *) {
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    { Lock l; g.steps = {{"copie", L"Copie des fichiers", L"", L"pending"}, {"py", L"Préparation de Python", L"", L"pending"}}; g.overall = 0; g.phase = RUNNING; g.label = g.eta = g.error = L""; g.log = LogDir() + L"\\assistant.log"; }
    wstring err; SetStep(0, L"run");
    if (C.source.empty()) {
        if (!MakeDirs(C.dir)) { SetStep(0, L"fail"); Finish(FAILED, L"Impossible de créer le dossier " + C.dir + L". Choisis un autre dossier."); return 0; }
        if (!Unpack(C.dir, 0, .05, err)) { SetStep(0, L"fail"); Finish(FAILED, err); return 0; }
    }
    SetStep(0, L"ok"); SetStep(1, L"run"); Say(L"Recherche de Python", .05);
    wstring py; if (!GetPython(py, err)) { SetStep(1, L"fail"); Finish(FAILED, err); return 0; }
    SetStep(1, L"ok"); Say(L"Démarrage", .08);

    GUID id; CoCreateGuid(&id); g_token.clear(); for (size_t i = 0; i < 16; i++) { char b[4]; snprintf(b, 4, "%02x", ((u8 *)&id)[i]); g_token += b; }
    g_port = FreePort();
    SetEnvironmentVariableW(L"NOCTYS_SETUP_NO_WINDOW", L"1"); SetEnvironmentVariableW(L"NOCTYS_SETUP_PORT", std::to_wstring(g_port).c_str());
    SetEnvironmentVariableW(L"NOCTYS_SETUP_TOKEN", W(g_token).c_str()); SetEnvironmentVariableW(L"PYTHONUTF8", L"1");
    SetEnvironmentVariableW(L"PATH", (Env(L"USERPROFILE") + L"\\.local\\bin;" + Env(L"PATH")).c_str());
    SECURITY_ATTRIBUTES sa = {sizeof sa, nullptr, TRUE};
    HANDLE lf = CreateFileW((LogDir() + L"\\moteur.log").c_str(), GENERIC_WRITE, FILE_SHARE_READ, &sa, CREATE_ALWAYS, 0, nullptr);
    HANDLE eng = Spawn(L"\"" + py + L"\" \"" + C.dir + L"\\outils\\setup_gui.py\"", C.dir, lf == INVALID_HANDLE_VALUE ? nullptr : lf); if (lf != INVALID_HANDLE_VALUE) CloseHandle(lf);
    auto dead = [&] { return !eng || WaitForSingleObject(eng, 0) == WAIT_OBJECT_0; };
    string out; int up = 0;
    for (int i = 0; i < 300 && !up && !dead() && !g_cancel; i++) { up = HttpLocal(g_port, "GET", "/api/state", "", out) == 200; if (!up) Sleep(200); }
    if (!up) { { Lock l; g.log = LogDir() + L"\\moteur.log"; } Finish(FAILED, L"Le moteur d'installation n'a pas démarré."); return 0; }
    { Lock l; g.log = C.dir + L"\\logs\\installation.log"; }
    auto b = [](bool x) { return string(x ? "true" : "false"); };
    char sz[32]; snprintf(sz, 32, "%.2f", C.model.size); for (char *q = sz; *q; q++) if (*q == ',') *q = '.';
    string body = "{\"token\":" + Q(g_token) + ",\"model\":" + Q(U(C.model.name)) + ",\"model_title\":" + Q(U(C.model.title)) + ",\"model_size\":" + sz +
        ",\"noctys\":" + b(C.noctys) + ",\"data_dir\":\"\",\"options\":{\"docker\":" + b(C.docker) + ",\"mcp\":" + b(C.dev) + ",\"git\":" + b(C.dev) + "},\"autostart\":" + b(C.autostart) +
        ",\"components\":[],\"fermer\":" + (C.background ? "\"arriere_plan\"" : "\"arreter\"") + ",\"accept\":{\"adult\":true,\"conditions\":true,\"confidentialite\":true}}";
    int code = HttpLocal(g_port, "POST", "/api/start", body, out);
    if (code != 200) { Finish(FAILED, L"L'installation n'a pas pu commencer (" + J::parse(out)["error"].w() + L")."); StopEngine(); return 0; }
    for (;;) {
        Sleep(350); if (g_cancel) { Finish(CANCELLED); return 0; }
        if (HttpLocal(g_port, "GET", "/api/state", "", out) != 200) { if (dead()) { g_port = 0; Finish(FAILED, L"Le moteur d'installation s'est arrêté."); return 0; } continue; }
        J s = J::parse(out); bool done = s["phase"].s == "done"; wstring bad;
        {
            Lock l; g.steps.resize(2); string cur = s["current"].s;
            for (auto &x : s["steps"].a) { Step t; t.key = x["key"].s; if (t.key == "composants" || t.key == "chromium" || t.key == "donnees" || ((t.key == "docker" || t.key == "images") && !C.docker) || ((t.key == "node" || t.key == "git") && !C.dev)) continue; t.title = x["title"].w(); t.detail = x["detail"].w(); t.status = x["status"].w(); t.took = (int)x["took"].n; if (t.key == cur) g.title = t.title; if (t.status == L"fail" && bad.empty()) bad = t.title + L" : " + t.detail; g.steps.push_back(t); }
            g.overall = std::max(g.overall, .08 + .92 * s["overall"].n); g.indet = s["indet"].n != 0;
            double bt = s["bytes_total"].n, bd = s["bytes_done"].n, sp = s["speed"].n;
            if (bt > 0) { bool big = bt > 1e9; g.label = big ? Num(bd / 1e9, 1) + L" sur " + Num(bt / 1e9, 1) + L" Go" : Num(bd / 1e6, 0) + L" sur " + Num(bt / 1e6, 0) + L" Mo"; if (sp > 0) g.label += L", " + Num(sp / 1e6, sp < 1e7 ? 1 : 0) + L" Mo/s"; }
            else g.label = s["label"].w();
            g.eta = Left(s["overall_eta"].t == J::Nul ? -1 : s["overall_eta"].n);
        }
        Ping();
        if (done) {
            bool ok = s["result"].s == "ok";
            if (ok && !C.desktop) for (auto &d : {Known(FOLDERID_Desktop), Env(L"USERPROFILE") + L"\\Desktop"}) DeleteFileW((d + L"\\NoctysAI.lnk").c_str());
            StopEngine(); Finish(ok ? OK : FAILED, ok ? L"" : bad.empty() ? L"Une étape indispensable a échoué." : bad); return 0;
        }
    }
}

inline DWORD WINAPI UpdateThread(void *) {
    { Lock l; g.steps = {{"x", L"Préparation des fichiers", L"", L"pending"}, {"m", L"Mise à jour de NoctysAI", L"", L"pending"}}; g.overall = 0; g.phase = RUNNING; g.label = g.eta = g.error = L""; g.log = LogDir() + L"\\assistant.log"; }
    wstring tmp = TempDir() + L"\\NoctysAI-setup-" + std::to_wstring(GetTickCount64()), src = C.source, err; SetStep(0, L"run");
    if (src.empty()) { src = tmp + L"\\NoctysAI"; if (!Unpack(src, 0, .3, err)) { SetStep(0, L"fail"); RemoveTree(tmp); Finish(FAILED, err + L" Ta version actuelle n'a pas été touchée."); return 0; } }
    SetStep(0, L"ok"); SetStep(1, L"run"); Say(L"Arrêt de NoctysAI", .32); { string o; if (HttpLocal(8787, "POST", "/system/shutdown", "{\"skip_script\": true}", o)) Sleep(2500); } KillDir(C.dir);
    struct K { const wchar_t *w; double p; } ks[] = {{L"arret", .4}, {L"arrêt", .4}, {L"sauvegarde", .5}, {L"copie", .65}, {L"biblioth", .8}, {L"icone", .95}, {L"est installee", 1}};
    wstring last; int code = Exec(L"powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"" + src + L"\\outils\\maj_manuelle.ps1\" -Dossier \"" + C.dir + L"\" -Source \"" + src + L"\" -SansRelance", src, [&](wstring l) {
        Log(L"  " + l); last = l; wstring low = Lower(l); double p = -1; for (auto &k : ks) if (low.find(k.w) != wstring::npos) p = k.p; Say(l, p); }, 1200000, CP_OEMCP);
    if (C.source.empty()) RemoveTree(tmp);
    if (code == 0) { SetStep(1, L"ok"); Finish(OK); } else { SetStep(1, L"fail"); Finish(FAILED, last + L" Ta version précédente est gardée dans le dossier _mises_a_jour."); }
    return 0;
}

inline DWORD WINAPI UninstallThread(void *) {
    { Lock l; g.phase = RUNNING; g.steps.clear(); g.indet = true; g.title = L"Désinstallation"; g.label = L"Arrêt de NoctysAI, puis retrait des fichiers"; g.log = LogDir() + L"\\assistant.log"; } Ping();
    wstring ps = LogDir() + L"\\desinstaller.ps1"; KillDir(C.dir); CopyFileW((C.dir + L"\\outils\\desinstaller.ps1").c_str(), ps.c_str(), FALSE); wstring kept;
    int code = Exec(L"powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"" + ps + L"\" -Racine \"" + C.dir + L"\" -Silencieux " + (C.keep ? L"-GarderDonnees" : L"-ToutEffacer"), LogDir(), [&](wstring l) { if (l.compare(0, 8, L"DONNEES=") == 0) kept = l.substr(8); }, 600000, CP_OEMCP);
    bool gone = !Exists(C.dir + L"\\backend\\main.py");
    { Lock l; g.label = kept; } Finish(code == 0 && gone ? OK : FAILED, L"Des fichiers sont encore utilisés dans " + C.dir + L". Ferme NoctysAI, puis réessaie."); return 0;
}

// ---------------------------------------------------------------- lancement de l'application
inline wstring LastError(const wstring &log) {      // dernière panne notée par outils/app.py
    wstring t = W(ReadAll(log)); size_t p = t.rfind(L"PANNE "); if (p == wstring::npos || t.size() - p > 1200) return L""; wstring l = t.substr(p + 6, t.find(L'\n', p) - p - 6); while (!l.empty() && l.back() < 33) l.pop_back(); return l.size() > 120 ? l.substr(0, 120) + L"…" : l;
}
inline HWND AppWindow(bool visible) {
    struct A { HWND h; bool v; } a = {nullptr, visible};
    EnumWindows([](HWND h, LPARAM p) -> BOOL {
        A *a = (A *)p; wchar_t t[64], c[64]; if (!GetWindowTextW(h, t, 64) || wcscmp(t, L"NoctysAI") || (a->v && !IsWindowVisible(h))) return TRUE;
        GetClassNameW(h, c, 64); if (!wcscmp(c, L"CabinetWClass")) return TRUE;      // un dossier « NoctysAI » ouvert dans l'Explorateur
        DWORD pid = 0; GetWindowThreadProcessId(h, &pid); HANDLE pr = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid); wchar_t e[2048] = L""; DWORD n = 2048;
        if (pr) { QueryFullProcessImageNameW(pr, 0, e, &n); CloseHandle(pr); } if (Lower(e).find(L"python") == wstring::npos) return TRUE;
        a->h = h; return FALSE; }, (LPARAM)&a);
    return a.h;
}
inline void Unblock(const wstring &d) {      // retire « venu d'Internet » des fichiers sortis d'un zip téléchargé
    WIN32_FIND_DATAW f; HANDLE h = FindFirstFileW((d + L"\\*").c_str(), &f); if (h == INVALID_HANDLE_VALUE) return;
    do { wstring n = f.cFileName; if (n == L"." || n == L".." || n == L"venv" || n == L".git" || n == L"_mises_a_jour" || (f.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT)) continue; wstring p = d + L"\\" + n;
         if (f.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) Unblock(p); else DeleteFileW((p + L":Zone.Identifier").c_str()); } while (FindNextFileW(h, &f));
    FindClose(h);
}
inline bool StartApp(const wstring &dir, DWORD *pid, HANDLE *h, const wstring &args = L"") {
    wstring mark = dir + L"\\venv\\.debloque", ver = W(Trim(ReadAll(dir + L"\\VERSION"))); if (W(Trim(ReadAll(mark))) != ver) { Unblock(dir); string v = U(ver); WriteAll(mark, v.data(), v.size()); }
    for (auto n : {L"NOCTYS_SETUP_NO_WINDOW", L"NOCTYS_SETUP_PORT", L"NOCTYS_SETUP_TOKEN"}) SetEnvironmentVariableW(n, nullptr);
    wstring pyw = dir + L"\\venv\\Scripts\\pythonw.exe", cmd = Exists(pyw) ? L"\"" + pyw + L"\" \"" + dir + L"\\outils\\app.py\"" + args : L"cmd /c \"\"" + dir + L"\\start_all.bat\" /silent\"";
    HANDLE p = Spawn(cmd, dir, nullptr, false, pid); if (p && pid) AllowSetForegroundWindow(ASFW_ANY); if (h) *h = p; else if (p) CloseHandle(p); return p != nullptr;
}
inline DWORD WINAPI LaunchThread(void *) {
    { Lock l; g.phase = RUNNING; g.indet = true; g.label = L"Ouverture"; g.log = C.dir + L"\\logs\\app.log"; } Ping();
    DWORD pid = 0; HANDLE p = nullptr; if (!StartApp(C.dir, &pid, &p)) { Finish(FAILED, L"Le programme n'a pas pu démarrer. Relance le Setup pour réparer NoctysAI."); return 0; }
    for (int i = 0; i < 1200; i++) {
        if (AppWindow(true)) { Finish(OK); return 0; }
        if (WaitForSingleObject(p, 100) == WAIT_OBJECT_0) {      // 0 : fenêtre déjà ouverte ou navigateur de secours. Tout le reste est une panne, jamais un silence.
            DWORD c = 0; GetExitCodeProcess(p, &c); if (c == 0) { Finish(OK); return 0; } wstring why = LastError(C.dir + L"\\logs\\app.log");
            Finish(FAILED, L"NoctysAI s'est arrêtée au démarrage (code " + std::to_wstring(c) + L"). " + (why.empty() ? L"Relance le Setup pour la réparer." : why)); return 0; }
        if (i == 60) Say(L"Encore un instant"); if (i == 200) Say(L"Le premier lancement est plus long");
    }
    Finish(FAILED, L"NoctysAI ne s'est pas ouverte après deux minutes. Ferme cette fenêtre et réessaie. Si ça recommence, le journal dit ce qui bloque."); return 0;
}
