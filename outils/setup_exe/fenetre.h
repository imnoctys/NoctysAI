// La vraie fenêtre de NoctysAI et le personnage du bureau. Programme natif : WebView2 (le moteur web de Windows) ne sert qu'à
// dessiner l'interface, dans une fenêtre qui appartient à NoctysAI.exe (barre des tâches, icône près de l'horloge, raccourcis).
#pragma once
#include "webview2.h"
#include <d3d11.h>
#include <dcomp.h>

// ---------------------------------------------------------------- WebView2
template <class F> struct Handler : IUnknown {      // tous les gestionnaires de WebView2 ont la même forme : Invoke(a, b)
    LONG n = 1; GUID id; F f; Handler(const GUID &i, F g) : id(i), f(g) {}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID r, void **o) override { if (r == IID_IUnknown || r == id) { *o = this; AddRef(); return S_OK; } *o = nullptr; return E_NOINTERFACE; }
    ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&n); }
    ULONG STDMETHODCALLTYPE Release() override { ULONG k = InterlockedDecrement(&n); if (!k) delete this; return k; }
    virtual HRESULT STDMETHODCALLTYPE Invoke(void *a, void *b) { f(a, b); return S_OK; }
    virtual ~Handler() {}
};
template <class F> static void *On(const GUID &id, F f) { return static_cast<IUnknown *>(new Handler<F>(id, f)); }
template <class T> static T *As(IUnknown *u, const GUID &id) { T *o = nullptr; if (u) u->QueryInterface(id, (void **)&o); return o; }
static wstring Take(LPWSTR p) { wstring s = p ? p : L""; if (p) CoTaskMemFree(p); return s; }

struct Pane { HWND w = nullptr; ICoreWebView2Controller *c = nullptr; ICoreWebView2 *v = nullptr; bool main = false, full = false; WINDOWPLACEMENT was = {}; };
static HMODULE g_loader; static ICoreWebView2Environment *g_env; static int g_web = 8787; static wstring g_root; static bool g_shown, g_bye; static HWND g_app; static HANDLE g_helper;
static bool g_quiet = false, g_max = false;      // ouverte avec Windows (/discret) : pas de fenêtre, juste l'icône près de l'horloge
static UINT g_taskbar; enum { TRAY = WM_APP + 20, READY = WM_APP + 21, QUIT_NOW = WM_APP + 22 };
static wstring WebUrl(const wstring &p = L"/") { return L"http://127.0.0.1:" + std::to_wstring(g_web) + p; }
static bool Local(const wstring &u) { wstring b = WebUrl(); return u.compare(0, b.size(), b) == 0 || u == L"about:blank" || u.empty(); }

static bool LoadWebView(const wstring &root) {      // faux si le moteur web de Windows manque : on passe alors à la fenêtre de secours
    g_loader = LoadLibraryW((root + L"\\venv\\Lib\\site-packages\\webview\\lib\\runtimes\\win-x64\\native\\WebView2Loader.dll").c_str()); if (!g_loader) { Log(L"WebView2Loader.dll introuvable"); return false; }
    auto ver = (HRESULT (STDAPICALLTYPE *)(LPCWSTR, LPWSTR *))(void *)GetProcAddress(g_loader, "GetAvailableCoreWebView2BrowserVersionString"); LPWSTR v = nullptr;
    if (!ver || FAILED(ver(nullptr, &v)) || !v) { Log(L"WebView2 n'est pas installé"); return false; } Log(L"WebView2 " + Take(v)); return true;
}
static wstring StateDir() { wstring d = Env(L"LOCALAPPDATA") + L"\\NoctysAI"; MakeDirs(d); return d; }
template <class F> static bool WithEnv(const wstring &data, F ready) {
    if (g_env) { ready(g_env); return true; }
    auto make = (HRESULT (STDAPICALLTYPE *)(LPCWSTR, LPCWSTR, void *, void *))(void *)GetProcAddress(g_loader, "CreateCoreWebView2EnvironmentWithOptions"); if (!make) return false; MakeDirs(data);
    HRESULT h = make(nullptr, data.c_str(), nullptr, On(IID_ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler, [ready](void *hr, void *e) {
        if (FAILED((HRESULT)(LONG_PTR)hr) || !e) { Log(L"Environnement WebView2 : erreur " + std::to_wstring((long)(LONG_PTR)hr)); ready((ICoreWebView2Environment *)nullptr); return; } g_env = (ICoreWebView2Environment *)e; g_env->AddRef(); ready(g_env); }));
    if (FAILED(h)) Log(L"WebView2 refuse de démarrer : " + std::to_wstring((long)h)); return SUCCEEDED(h);
}
static void Fit(Pane *p) { RECT r; if (p->c && GetClientRect(p->w, &r)) p->c->SetBounds(r); }
static void OpenOutside(const wstring &u) { wstring l = Lower(u); if (l.compare(0, 7, L"http://") == 0 || l.compare(0, 8, L"https://") == 0 || l.compare(0, 7, L"mailto:") == 0) ShellExecuteW(nullptr, L"open", u.c_str(), nullptr, nullptr, SW_SHOWNORMAL); }
static HWND AppCreate(bool main, int x, int y, int w, int h);
static void Wire(Pane *p) {
    INT64 t; ICoreWebView2Settings *s = nullptr; p->v->Settings((void **)&s); if (s) { s->SetIsStatusBarEnabled(FALSE); s->SetAreDevToolsEnabled(FALSE); s->SetIsZoomControlEnabled(FALSE); if (auto s3 = As<ICoreWebView2Settings3>(s, IID_ICoreWebView2Settings3)) { s3->SetAreBrowserAcceleratorKeysEnabled(FALSE); s3->Release(); } s->Release(); }
    p->v->add_PermissionRequested(On(IID_ICoreWebView2PermissionRequestedEventHandler, [](void *, void *a) { auto e = (ICoreWebView2PermissionRequestedEventArgs *)a; LPWSTR u = nullptr; e->Uri(&u); if (Local(Take(u))) e->SetState(1); }), &t);      // micro, notifications… pour NoctysAI seulement
    p->v->add_NewWindowRequested(On(IID_ICoreWebView2NewWindowRequestedEventHandler, [](void *, void *a) {
        auto e = (ICoreWebView2NewWindowRequestedEventArgs *)a; LPWSTR u = nullptr; e->Uri(&u); wstring url = Take(u); e->SetHandled(TRUE); if (!Local(url)) { OpenOutside(url); return; }
        int x = CW_USEDEFAULT, y = CW_USEDEFAULT, w = 1200, h = 800; ICoreWebView2WindowFeatures *f = nullptr; if (SUCCEEDED(e->WindowFeatures((void **)&f)) && f) { BOOL b = FALSE; UINT32 q = 0; f->HasPosition(&b); if (b) { f->Left(&q); x = (int)q; f->Top(&q); y = (int)q; } f->HasSize(&b); if (b) { f->Width(&q); w = (int)q; f->Height(&q); h = (int)q; } f->Release(); }
        ICoreWebView2Deferral *d = nullptr; e->GetDeferral((void **)&d); e->AddRef(); HWND n = AppCreate(false, x, y, w, h); Pane *c = (Pane *)GetWindowLongPtrW(n, GWLP_USERDATA);
        g_env->CreateCoreWebView2Controller(n, On(IID_ICoreWebView2CreateCoreWebView2ControllerCompletedHandler, [c, e, d](void *, void *k) {
            if (k) { c->c = (ICoreWebView2Controller *)k; c->c->AddRef(); c->c->CoreWebView2((void **)&c->v); Wire(c); Fit(c); e->SetNewWindow(c->v); ShowWindow(c->w, SW_SHOW); } if (d) { d->Complete(); d->Release(); } e->Release(); }));
    }), &t);
    p->v->add_WindowCloseRequested(On(IID_ICoreWebView2WindowCloseRequestedEventHandler, [p](void *, void *) { PostMessageW(p->w, WM_CLOSE, 0, 0); }), &t);
    p->v->add_ContainsFullScreenElementChanged(On(IID_ICoreWebView2ContainsFullScreenElementChangedEventHandler, [p](void *, void *) {
        BOOL f = FALSE; p->v->ContainsFullScreenElement(&f); if ((f != 0) == p->full) return; p->full = f != 0; LONG st = GetWindowLongW(p->w, GWL_STYLE);
        if (f) { p->was.length = sizeof p->was; GetWindowPlacement(p->w, &p->was); MONITORINFO mi = {sizeof mi}; GetMonitorInfoW(MonitorFromWindow(p->w, MONITOR_DEFAULTTONEAREST), &mi); SetWindowLongW(p->w, GWL_STYLE, st & ~WS_OVERLAPPEDWINDOW); SetWindowPos(p->w, HWND_TOP, mi.rcMonitor.left, mi.rcMonitor.top, mi.rcMonitor.right - mi.rcMonitor.left, mi.rcMonitor.bottom - mi.rcMonitor.top, SWP_FRAMECHANGED); }
        else { SetWindowLongW(p->w, GWL_STYLE, st | WS_OVERLAPPEDWINDOW); SetWindowPlacement(p->w, &p->was); SetWindowPos(p->w, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED); } }), &t);
    p->v->add_ProcessFailed(On(IID_ICoreWebView2ProcessFailedEventHandler, [p](void *, void *a) { int k = 0; ((ICoreWebView2ProcessFailedEventArgs *)a)->ProcessFailedKind(&k); Log(L"Moteur web : incident " + std::to_wstring(k)); if (k == 1 || k == 2) p->v->Reload(); else if (k == 0) { wstring me = L"\"" + SelfPath() + L"\" /reprise"; Spawn(me, g_root, nullptr, false); ExitProcess(5); } }), &t);
}

// ---------------------------------------------------------------- l'application
static void SaveWindow(HWND w) {
    WINDOWPLACEMENT p = {sizeof p}; if (!GetWindowPlacement(w, &p)) return; RECT r = p.rcNormalPosition; int a = r.right - r.left, b = r.bottom - r.top; if (a < 600 || b < 400) return;
    string s = "{\"width\": " + std::to_string(a) + ", \"height\": " + std::to_string(b) + ", \"x\": " + std::to_string(r.left) + ", \"y\": " + std::to_string(r.top) + ", \"max\": " + (p.showCmd == SW_SHOWMAXIMIZED ? "true" : "false") + "}"; WriteAll(StateDir() + L"\\fenetre.json", s.data(), s.size());
}
static J Prefs() { return J::parse(ReadAll(g_root + L"\\lancement.json")); }
static DWORD WINAPI Post(void *p) { string *s = (string *)p, o; size_t k = s->find('|'); HttpLocal(g_web, "POST", s->substr(0, k), s->substr(k + 1), o); delete s; return 0; }
static HANDLE PostAsync(const string &path, const string &body = "{}") { return CreateThread(nullptr, 0, Post, new string(path + "|" + body), 0, nullptr); }
static void Tray(HWND w, bool on) {
    NOTIFYICONDATAW n = {}; n.cbSize = sizeof n; n.hWnd = w; n.uID = 1; n.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP; n.uCallbackMessage = TRAY; n.hIcon = (HICON)LoadImageW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_SHARED); wcscpy(n.szTip, L"NoctysAI"); Shell_NotifyIconW(on ? NIM_ADD : NIM_DELETE, &n);
}
static void Front(HWND w) { ShowWindow(w, IsIconic(w) ? SW_RESTORE : g_max ? SW_SHOWMAXIMIZED : SW_SHOW); g_max = false; SetForegroundWindow(w); }
static void Bye(HWND w) {      // ferme tout : modèle, serveur, Ollama, Docker, personnage du bureau
    if (g_bye) return; g_bye = true; SaveWindow(w); SetWindowTextW(w, L"NoctysAI (fermeture)"); ShowWindow(w, SW_HIDE); Tray(w, false); J d = Prefs()["fermer_docker"]; bool docker = d.t == J::Nul || d.n != 0;
    HANDLE h = PostAsync("/system/shutdown", string("{\"fenetre\": true, \"close_window\": false, \"stop_ollama\": true, \"stop_docker\": ") + (docker ? "true" : "false") + "}"); if (h) { WaitForSingleObject(h, 5000); CloseHandle(h); } DestroyWindow(w);
}
static LRESULT CALLBACK AppProc(HWND w, UINT m, WPARAM a, LPARAM b) {
    Pane *p = (Pane *)GetWindowLongPtrW(w, GWLP_USERDATA); if (m == WM_NCCREATE) { p = (Pane *)((CREATESTRUCTW *)b)->lpCreateParams; p->w = w; SetWindowLongPtrW(w, GWLP_USERDATA, (LONG_PTR)p); } if (!p) return DefWindowProcW(w, m, a, b);
    if (g_taskbar && m == g_taskbar && p->main) { Tray(w, true); return 0; }
    switch (m) {
    case WM_SIZE: if (p->c) { p->c->SetIsVisible(a != SIZE_MINIMIZED); if (a != SIZE_MINIMIZED) Fit(p); } return 0;
    case WM_MOVE: return 0;
    case WM_SHOWWINDOW: if (p->c) p->c->SetIsVisible(a != 0); break;
    case WM_SETFOCUS: if (p->c) p->c->MoveFocus(0); return 0;
    case WM_ERASEBKGND: { RECT r; GetClientRect(w, &r); FillRect((HDC)a, &r, (HBRUSH)GetStockObject(BLACK_BRUSH)); return 1; }
    case WM_GETMINMAXINFO: { float s = GetDpiForWindow(w) / 96.f; ((MINMAXINFO *)b)->ptMinTrackSize = {(LONG)((p->main ? 820 : 420) * s), (LONG)((p->main ? 560 : 320) * s)}; return 0; }
    case WM_DPICHANGED: { RECT *r = (RECT *)b; SetWindowPos(w, nullptr, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE); return 0; }
    case WM_HOTKEY: if (a == 2) { HANDLE t = PostAsync("/pc/stop"); if (t) CloseHandle(t); } else Front(w); return 0;      // Ctrl+Alt+Échap : arrêt immédiat des actions sur le PC, où que tu sois
    case TRAY: {
        if (b == WM_LBUTTONUP || b == WM_LBUTTONDBLCLK) Front(w);
        else if (b == WM_RBUTTONUP) { HMENU h = CreatePopupMenu(); AppendMenuW(h, 0, 1, L"Ouvrir NoctysAI"); AppendMenuW(h, 0, 2, L"Mode invité"); AppendMenuW(h, 0, 3, L"Verrouiller le coffre"); AppendMenuW(h, MF_SEPARATOR, 0, nullptr); AppendMenuW(h, 0, 4, L"Quitter et arrêter l'IA"); SetMenuDefaultItem(h, 1, FALSE);
            POINT c; GetCursorPos(&c); SetForegroundWindow(w); int k = TrackPopupMenu(h, TPM_RETURNCMD | TPM_NONOTIFY | TPM_RIGHTBUTTON, c.x, c.y, 0, w, nullptr); DestroyMenu(h); HANDLE t = nullptr; if (k == 1) Front(w); else if (k == 2) t = PostAsync("/safety/guest", "{\"on\": true}"); else if (k == 3) t = PostAsync("/safety/lock/lock"); else if (k == 4) Bye(w); if (t) CloseHandle(t); }
        return 0; }
    case WM_CLOSE: if (!p->main) { DestroyWindow(w); return 0; } if (Prefs()["fermer"].s == "arriere_plan") { SaveWindow(w); ShowWindow(w, SW_HIDE); return 0; } Bye(w); return 0;
    case WM_QUERYENDSESSION: return TRUE;
    case WM_ENDSESSION: if (a && p->main) SaveWindow(w); return 0;
    case QUIT_NOW: g_bye = true; SaveWindow(w); Tray(w, false); DestroyWindow(w); return 0;      // le Setup met NoctysAI à jour
    case WM_NCDESTROY: { bool main = p->main; if (p->c) { p->c->Close(); p->c->Release(); } if (p->v) p->v->Release(); SetWindowLongPtrW(w, GWLP_USERDATA, 0); delete p; if (main) PostQuitMessage(0); return 0; }
    }
    return DefWindowProcW(w, m, a, b);
}
static HWND AppCreate(bool main, int x, int y, int w, int h) {
    static bool reg; HINSTANCE hi = GetModuleHandleW(nullptr); if (!reg) { WNDCLASSEXW c = {sizeof c}; c.lpfnWndProc = AppProc; c.hInstance = hi; c.lpszClassName = L"NoctysApp"; c.hIcon = LoadIconW(hi, MAKEINTRESOURCEW(1)); c.hIconSm = (HICON)LoadImageW(hi, MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_SHARED); c.hCursor = LoadCursorW(nullptr, IDC_ARROW); RegisterClassExW(&c); reg = true; }
    Pane *p = new Pane; p->main = main; HWND n = CreateWindowExW(0, L"NoctysApp", L"NoctysAI", WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, x, y, w, h, nullptr, nullptr, hi, p);
    BOOL dark = TRUE; DwmSetWindowAttribute(n, 20, &dark, sizeof dark); COLORREF bar = RGB(0, 0, 0), txt = RGB(235, 235, 240); DwmSetWindowAttribute(n, 35, &bar, sizeof bar); DwmSetWindowAttribute(n, 36, &txt, sizeof txt); return n;
}
static bool AppOpen(HWND splash) {      // l'interface se charge cachée ; l'écran d'ouverture reste jusqu'à ce qu'elle soit dessinée
    J g = J::parse(ReadAll(StateDir() + L"\\fenetre.json")); int w = (int)g["width"].n, h = (int)g["height"].n, x = (int)g["x"].n, y = (int)g["y"].n; bool max = g["max"].n != 0;
    RECT want = {x, y, x + w, y + h}; if (w < 600 || h < 400 || !MonitorFromRect(&want, MONITOR_DEFAULTTONULL)) { RECT a; SystemParametersInfoW(SPI_GETWORKAREA, 0, &a, 0); w = std::min<int>(1440 * GetDpiForSystem() / 96, (a.right - a.left) * 9 / 10); h = std::min<int>(900 * GetDpiForSystem() / 96, (a.bottom - a.top) * 9 / 10); x = a.left + (a.right - a.left - w) / 2; y = a.top + (a.bottom - a.top - h) / 2; }
    g_app = AppCreate(true, x, y, w, h); Pane *p = (Pane *)GetWindowLongPtrW(g_app, GWLP_USERDATA); g_taskbar = RegisterWindowMessageW(L"TaskbarCreated");
    SetEnvironmentVariableW(L"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", L"--disable-features=Translate,OptimizationGuideModelDownloading,OptimizationHintsFetching,MediaRouter,AutofillServerCommunication --disable-background-networking --disable-component-update --disable-sync --no-pings --disable-breakpad --autoplay-policy=no-user-gesture-required");
    return WithEnv(StateDir() + L"\\webview", [p, splash, max](ICoreWebView2Environment *e) {
        if (!e) { PostMessageW(splash, READY, 0, 0); return; }
        e->CreateCoreWebView2Controller(p->w, On(IID_ICoreWebView2CreateCoreWebView2ControllerCompletedHandler, [p, splash, max](void *hr, void *k) {
            if (!k) { Log(L"Fenêtre WebView2 : erreur " + std::to_wstring((long)(LONG_PTR)hr)); PostMessageW(splash, READY, 0, 0); return; }
            p->c = (ICoreWebView2Controller *)k; p->c->AddRef(); p->c->CoreWebView2((void **)&p->v); if (auto c2 = As<ICoreWebView2Controller2>(p->c, IID_ICoreWebView2Controller2)) { c2->SetDefaultBackgroundColor({255, 0, 0, 0}); c2->Release(); } Wire(p); Fit(p); p->c->SetIsVisible(TRUE); INT64 t;
            p->v->add_NavigationCompleted(On(IID_ICoreWebView2NavigationCompletedEventHandler, [p, splash, max](void *, void *) { if (g_shown) return; g_shown = true; if (g_quiet) { g_max = max; p->c->SetIsVisible(FALSE); } else { ShowWindow(p->w, max ? SW_SHOWMAXIMIZED : SW_SHOW); SetForegroundWindow(p->w); } Tray(p->w, true); RegisterHotKey(p->w, 1, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, 'N'); if (!RegisterHotKey(p->w, 2, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_ESCAPE)) Log(L"Ctrl+Alt+Échap est déjà pris par un autre programme"); Log(L"Interface affichée"); PostMessageW(splash, READY, 1, 0); }), &t);
            p->v->Navigate(WebUrl().c_str()); }));
    });
}

// ---------------------------------------------------------------- le personnage sur le bureau : fenêtre vraiment transparente
static struct Desk { HWND w = nullptr; ICoreWebView2Controller *c = nullptr; ICoreWebView2 *v = nullptr; ICoreWebView2CompositionController *cc = nullptr; IDCompositionDevice *dev = nullptr; IDCompositionTarget *tg = nullptr; IDCompositionVisual *root = nullptr; RECT hit = {}; bool all = false, through = false, drag = false, hidden = false; POINT grab = {}; string last; int fails = 0; } K;
static void DeskSay(const string &json) { if (K.v) K.v->PostWebMessageAsJson(W(json).c_str()); }
static string Esc(const wstring &s) { string o; for (unsigned char c : U(s)) { if (c == '"' || c == '\\') { o += '\\'; o += (char)c; } else if (c >= 32) o += (char)c; } return o; }
static string World() {      // écrans, fenêtres visibles et programme au premier plan : la page décide où il marche et s'assoit
    static string o; o = "{\"t\":\"monde\",\"ecrans\":["; EnumDisplayMonitors(nullptr, nullptr, [](HMONITOR m, HDC, LPRECT, LPARAM) -> BOOL { MONITORINFO i = {sizeof i}; GetMonitorInfoW(m, &i); char b[200]; snprintf(b, 200, "%s[%ld,%ld,%ld,%ld,%ld,%ld,%ld,%ld,%d]", o.back() == '[' ? "" : ",", i.rcMonitor.left, i.rcMonitor.top, i.rcMonitor.right, i.rcMonitor.bottom, i.rcWork.left, i.rcWork.top, i.rcWork.right, i.rcWork.bottom, (int)(i.dwFlags & 1)); o += b; return TRUE; }, 0);
    o += "],\"fenetres\":["; static int z; z = 0; EnumWindows([](HWND h, LPARAM) -> BOOL {
        wchar_t n[40] = L""; z++; if (h == K.w || !IsWindowVisible(h) || !GetWindowTextW(h, n, 40) || z > 400 || !wcscmp(n, L"NoctysAI \u2014 Compagnon")) return TRUE;      // le dernier : la fenêtre invisible que WebView2 crée pour lui, il s'y asseyait dans le vide
        DWORD ck = 0; DwmGetWindowAttribute(h, 14, &ck, sizeof ck); if (ck || (GetWindowLongW(h, GWL_EXSTYLE) & WS_EX_TRANSPARENT)) return TRUE; RECT r; if (FAILED(DwmGetWindowAttribute(h, 9, &r, sizeof r))) GetWindowRect(h, &r);
        char b[200]; snprintf(b, 200, "%s[%lld,%ld,%ld,%ld,%ld,%d,%d,%d]", o.back() == '[' ? "" : ",", (long long)(LONG_PTR)h, r.left, r.top, r.right, r.bottom, z, IsZoomed(h) ? 1 : 0, IsIconic(h) ? 1 : 0); o += b; return TRUE; }, 0);
    HWND f = GetForegroundWindow(); wchar_t t[200] = L"", c[64] = L""; GetWindowTextW(f, t, 200); GetClassNameW(f, c, 64); bool game = false; wstring cl = c;
    if (f && f != K.w && *t && cl != L"WorkerW" && cl != L"Progman" && cl != L"Shell_TrayWnd" && cl != L"NoctysApp") { RECT r; GetWindowRect(f, &r); MONITORINFO i = {sizeof i}; GetMonitorInfoW(MonitorFromWindow(f, MONITOR_DEFAULTTONEAREST), &i); game = r.left <= i.rcMonitor.left && r.top <= i.rcMonitor.top && r.right >= i.rcMonitor.right && r.bottom >= i.rcMonitor.bottom && !(GetWindowLongW(f, GWL_STYLE) & WS_CAPTION); }
    POINT mp; GetCursorPos(&mp); LASTINPUTINFO li = {sizeof li}; GetLastInputInfo(&li); SYSTEM_POWER_STATUS pw = {}; GetSystemPowerStatus(&pw); bool bat = pw.ACLineStatus == 0 && pw.BatteryLifePercent <= 100;      // souris, absence (par pas de 10 s), batterie (-1 : sur secteur)
    char e[160]; snprintf(e, 160, ",\"souris\":[%ld,%ld],\"absent\":%lu,\"batterie\":%d}", mp.x, mp.y, (GetTickCount() - li.dwTime) / 10000 * 10, bat ? pw.BatteryLifePercent : -1);
    o += "],\"app\":\"" + Esc(t) + "\",\"jeu\":" + (game ? "true" : "false") + e; return o;
}
static void Through(bool on) { if (on == K.through) return; K.through = on; LONG x = GetWindowLongW(K.w, GWL_EXSTYLE); SetWindowLongW(K.w, GWL_EXSTYLE, on ? x | WS_EX_TRANSPARENT : x & ~WS_EX_TRANSPARENT); }
static void DeskMessage(const string &s) {
    J m = J::parse(s); string t = m["t"].s; RECT r; GetWindowRect(K.w, &r);
    if (t == "pos" && !K.drag) SetWindowPos(K.w, HWND_TOPMOST, (int)m["x"].n, (int)m["y"].n, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER);
    else if (t == "taille") { int w = (int)m["w"].n, h = (int)m["h"].n; if (w > 50 && h > 50 && w < 3000 && h < 3000) { SetWindowPos(K.w, HWND_TOPMOST, 0, 0, w, h, SWP_NOMOVE | SWP_NOACTIVATE); if (K.c) K.c->SetBounds({0, 0, w, h}); } }
    else if (t == "zone") { K.hit = {(LONG)m["x"].n, (LONG)m["y"].n, (LONG)(m["x"].n + m["w"].n), (LONG)(m["y"].n + m["h"].n)}; K.all = m["tout"].n != 0; }
    else if (t == "prendre") { K.drag = true; POINT c; GetCursorPos(&c); K.grab = {c.x - r.left, c.y - r.top}; SetCapture(K.w); }
    else if (t == "cacher") { K.hidden = m["on"].n != 0; ShowWindow(K.w, K.hidden ? SW_HIDE : SW_SHOWNOACTIVATE); if (K.c) K.c->SetIsVisible(!K.hidden); }
    else if (t == "clavier") { SetForegroundWindow(K.w); if (K.c) K.c->MoveFocus(0); }
    else if (t == "quitter") DestroyWindow(K.w);
}
static LRESULT CALLBACK DeskProc(HWND w, UINT m, WPARAM a, LPARAM b) {
    switch (m) {
    case WM_MOUSEMOVE: case WM_LBUTTONDOWN: case WM_LBUTTONUP: case WM_LBUTTONDBLCLK: case WM_RBUTTONDOWN: case WM_RBUTTONUP: case WM_MOUSEWHEEL: case WM_MOUSELEAVE: {
        if (m == WM_MOUSEMOVE) { TRACKMOUSEEVENT t = {sizeof t, TME_LEAVE, w, 0}; TrackMouseEvent(&t); }
        if (K.drag && m == WM_MOUSEMOVE) { POINT c; GetCursorPos(&c); SetWindowPos(w, nullptr, c.x - K.grab.x, c.y - K.grab.y, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER); return 0; }
        if (m == WM_LBUTTONDOWN) SetCapture(w); if (m == WM_LBUTTONUP) { ReleaseCapture(); if (K.drag) { K.drag = false; RECT r; GetWindowRect(w, &r); DeskSay("{\"t\":\"lache\",\"x\":" + std::to_string(r.left) + ",\"y\":" + std::to_string(r.top) + "}"); } }
        POINT p = {m == WM_MOUSELEAVE ? 0 : GET_X_LPARAM(b), m == WM_MOUSELEAVE ? 0 : GET_Y_LPARAM(b)}; if (m == WM_MOUSEWHEEL) ScreenToClient(w, &p);
        if (K.cc) K.cc->SendMouseInput((int)m, m == WM_MOUSELEAVE ? 0 : (int)(GET_KEYSTATE_WPARAM(a) & 0x7f), m == WM_MOUSEWHEEL ? (UINT32)GET_WHEEL_DELTA_WPARAM(a) : 0, p); return 0; }
    case WM_SETCURSOR: { HCURSOR c = nullptr; if (K.cc && SUCCEEDED(K.cc->Cursor(&c)) && c) { SetCursor(c); return TRUE; } break; }
    case WM_MOUSEACTIVATE: return MA_NOACTIVATE;
    case WM_SETFOCUS: if (K.c) K.c->MoveFocus(0); return 0;
    case WM_TIMER:
        if (a == 1) { if (K.hidden || K.drag) return 0; POINT c; RECT r; GetCursorPos(&c); GetWindowRect(w, &r); int W_ = r.right - r.left, H_ = r.bottom - r.top; RECT z = K.all ? r : RECT{r.left + K.hit.left * W_ / 1000, r.top + K.hit.top * H_ / 1000, r.left + K.hit.right * W_ / 1000, r.top + K.hit.bottom * H_ / 1000}; Through(!PtInRect(&z, c)); }
        else if (a == 2) { string s = World(); if (s != K.last) { K.last = s; DeskSay(s); } }
        else if (a == 3) { string o; K.fails = HttpLocal(g_web, "GET", "/health", "", o) == 200 ? 0 : K.fails + 1; if (K.fails > 4) DestroyWindow(w); }      // NoctysAI est fermée : il s'en va
        return 0;
    case WM_DESTROY: PostQuitMessage(0); return 0;
    }
    return DefWindowProcW(w, m, a, b);
}
static int DeskMain(HINSTANCE hi, const wstring &root) {
    CreateMutexW(nullptr, FALSE, L"NoctysAI-Compagnon-Bureau"); if (GetLastError() == ERROR_ALREADY_EXISTS) return 0; g_root = root; if (!LoadWebView(root)) return 4; string o; for (int i = 0; i < 60 && HttpLocal(g_web, "GET", "/health", "", o) != 200; i++) Sleep(1000);
    HMODULE dc = LoadLibraryW(L"dcomp.dll"); auto mk = dc ? (HRESULT (WINAPI *)(IUnknown *, REFIID, void **))(void *)GetProcAddress(dc, "DCompositionCreateDevice2") : nullptr;
    WNDCLASSW c = {}; c.lpfnWndProc = DeskProc; c.hInstance = hi; c.lpszClassName = L"NoctysCompagnon"; c.style = CS_DBLCLKS; c.hCursor = LoadCursorW(nullptr, IDC_ARROW); RegisterClassW(&c); RECT a; SystemParametersInfoW(SPI_GETWORKAREA, 0, &a, 0); float s = GetDpiForSystem() / 96.f; int w = 300 * s, h = 420 * s;
    K.w = CreateWindowExW(WS_EX_NOREDIRECTIONBITMAP | WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, L"NoctysCompagnon", L"NoctysAI, compagnon", WS_POPUP, a.right - w - 60, a.bottom - h, w, h, nullptr, nullptr, hi, nullptr); SetLayeredWindowAttributes(K.w, 0, 255, LWA_ALPHA); K.hit = {220, 40, 780, 980};
    if (!mk || FAILED(mk(nullptr, __uuidof(IDCompositionDevice), (void **)&K.dev)) || FAILED(K.dev->CreateTargetForHwnd(K.w, TRUE, &K.tg)) || FAILED(K.dev->CreateVisual(&K.root))) { Log(L"DirectComposition indisponible"); return 4; } K.tg->SetRoot(K.root);
    SetEnvironmentVariableW(L"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", L"--disable-features=Translate,MediaRouter,CalculateNativeWinOcclusion --disable-background-networking --disable-component-update --disable-sync --no-pings --disable-breakpad --autoplay-policy=no-user-gesture-required"); static int bad = 0;
    bool ok = WithEnv(StateDir() + L"\\compagnon-natif", [w, h](ICoreWebView2Environment *e) {
        auto e3 = As<ICoreWebView2Environment3>(e, IID_ICoreWebView2Environment3); if (!e3) { bad = 4; PostQuitMessage(4); return; }
        e3->CreateCoreWebView2CompositionController(K.w, On(IID_ICoreWebView2CreateCoreWebView2CompositionControllerCompletedHandler, [w, h](void *hr, void *k) {
            if (!k) { Log(L"Personnage : erreur " + std::to_wstring((long)(LONG_PTR)hr)); bad = 4; PostQuitMessage(4); return; } K.cc = (ICoreWebView2CompositionController *)k; K.cc->AddRef(); K.c = As<ICoreWebView2Controller>(K.cc, IID_ICoreWebView2Controller);
            if (auto c2 = As<ICoreWebView2Controller2>(K.c, IID_ICoreWebView2Controller2)) { c2->SetDefaultBackgroundColor({0, 0, 0, 0}); c2->Release(); } K.cc->SetRootVisualTarget(K.root); K.dev->Commit(); K.c->SetBounds({0, 0, w, h}); K.c->SetIsVisible(TRUE); K.c->CoreWebView2((void **)&K.v); Pane *p = new Pane; p->w = K.w; p->c = K.c; p->v = K.v; Wire(p); INT64 t;
            K.v->add_WebMessageReceived(On(IID_ICoreWebView2WebMessageReceivedEventHandler, [](void *, void *a) { LPWSTR j = nullptr; ((ICoreWebView2WebMessageReceivedEventArgs *)a)->WebMessageAsJson(&j); DeskMessage(U(Take(j))); }), &t);
            K.v->add_NavigationCompleted(On(IID_ICoreWebView2NavigationCompletedEventHandler, [](void *, void *) { K.last.clear(); DeskSay("{\"t\":\"dpi\",\"k\":" + std::to_string(GetDpiForWindow(K.w) / 96.) + "}"); Log(L"Personnage affiché"); }), &t);
            K.v->Navigate(WebUrl(L"/static/desk.html?mode=natif").c_str()); })); });
    if (!ok) return 4; ShowWindow(K.w, SW_SHOWNOACTIVATE); SetTimer(K.w, 1, 30, nullptr); SetTimer(K.w, 2, 120, nullptr); SetTimer(K.w, 3, 10000, nullptr);
    MSG m; while (GetMessageW(&m, nullptr, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); } if (K.c) K.c->Close(); return bad;
}
