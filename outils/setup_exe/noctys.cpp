// NoctysAI.exe : un seul programme pour installer, mettre à jour, désinstaller et ouvrir NoctysAI.
//   Setup-NoctysAI-<version>.exe  = ce programme + le zip de NoctysAI collé à la fin : [exe][zip][taille sur 8 octets]["NOCTYSZ1"]
//   NoctysAI.exe (dossier installé) ouvre l'application ; sans environnement Python, il propose l'installation
//   Options : /installer  /desinstaller  /identite (raccourcis)  /essai (vérifie seulement que Windows accepte de le lancer)
// Fenêtre dessinée avec GDI+ et GDI, sans dépendance. Compilé avec Zig : voir outils/fabriquer_setup.py.
#include "travail.h"
#include "chat.h"
#include "fenetre.h"
using namespace Gdiplus;

HANDLE g_job; volatile bool g_cancel; Shared g; HWND g_wnd; Choice C; Zip g_zip; int g_port; string g_token;

enum Mode { INSTALL, UPDATE, UNINSTALL, LAUNCH } mode = INSTALL;
enum Page { HOME, MODELS, OPTIONS, READER, WORK, DONE, FAIL } page = HOME;
enum Id { NONE, B_MIN, B_CLOSE, B_MAIN, B_BACK, B_MODEL, B_DIR, B_OPT, B_READ, B_LOG, B_FOLDER, B_QUIT, B_STOP, D_YES, D_NO, B_WEB, K_ADULT, K_LEGAL, O_FIRST, O_LAST = O_FIRST + 9, T_FIRST = 60, T_LAST = 69, M_FIRST = 100 };
struct Hit { RectF r; int id; bool cap; };
struct Dlg { bool on = false; wstring title, text, yes, no; int act = 0; } dlg;

static float S = 1; static int WW = 960, HH = 600; static const int LW = 360;
static vector<Hit> hits; static int hover, focus_, down; static bool kbd;
static vector<Model> models; static wstring noctysList; static Machine pc; static vector<std::pair<wstring, wstring>> docs; static int doc = 0;
static wstring verNew, relNew, verOld, relOld; static vector<wstring> news; static bool adult, legal, dark, motion = true, hasPayload;
static float scroll_, scrollMax; static bool dragBar; static float shown;                     // défilement, progression affichée
static HDC back, old; static HBITMAP backB, oldB; static bool dirtyL = true, dirtyR = true; static ULONGLONG slide;
static ITaskbarList3 *task; static UINT taskMsg;
struct Pal { COLORREF bg, ink, dim, line, soft, btn, btnInk, acc, bad; } P;
static const COLORREF NIGHT = RGB(0, 0, 0);

static Color GC(COLORREF c, int a = 255) { return Color((BYTE)a, GetRValue(c), GetGValue(c), GetBValue(c)); }
static COLORREF Mix(COLORREF a, COLORREF b, float t) { return RGB(GetRValue(a) + (GetRValue(b) - GetRValue(a)) * t, GetGValue(a) + (GetGValue(b) - GetGValue(a)) * t, GetBValue(a) + (GetBValue(b) - GetBValue(a)) * t); }
static void Theme() {
    dark = !RegInt(L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", L"AppsUseLightTheme", 1);
    P = dark ? Pal{RGB(28, 28, 32), RGB(245, 245, 247), RGB(166, 166, 176), RGB(56, 56, 63), RGB(40, 40, 46), RGB(255, 255, 255), RGB(0, 0, 0), RGB(155, 133, 255), RGB(255, 122, 122)}
             : Pal{RGB(255, 255, 255), RGB(12, 12, 14), RGB(98, 98, 108), RGB(226, 226, 230), RGB(244, 244, 246), RGB(0, 0, 0), RGB(255, 255, 255), RGB(91, 63, 217), RGB(190, 32, 48)};
}

// ---------------------------------------------------------------- dessin (coordonnées logiques, multipliées par l'échelle de l'écran)
static HFONT Fnt(int size, int weight) {
    static std::map<int, HFONT> f; static float at = 0; if (at != S) { for (auto &x : f) DeleteObject(x.second); f.clear(); at = S; }
    HFONT &h = f[size * 1000 + weight]; if (h) return h;
    LOGFONTW l = {}; l.lfHeight = -(int)lround(size * S); l.lfWeight = weight; l.lfCharSet = DEFAULT_CHARSET; l.lfQuality = CLEARTYPE_NATURAL_QUALITY; wcscpy(l.lfFaceName, L"Segoe UI"); return h = CreateFontIndirectW(&l);
}
static Graphics *G; static HDC D;
static float Text(const wstring &t, float x, float y, float w, int size, int weight, COLORREF c, UINT fl = DT_WORDBREAK, float h = 0) {
    if (G) G->Flush(FlushIntentionSync);
    HGDIOBJ o = SelectObject(D, Fnt(size, weight)); SetBkMode(D, TRANSPARENT); SetTextColor(D, c);
    RECT r = {lround(x * S), lround(y * S), lround((x + w) * S), lround((y + (h ? h : 4000)) * S)}, m = r;
    int k = DrawTextW(D, t.c_str(), (int)t.size(), &m, (fl & ~DT_VCENTER) | DT_NOPREFIX | DT_CALCRECT);
    if (h && (fl & DT_VCENTER)) { r.top += (r.bottom - r.top - k) / 2; }
    if (!(fl & 0x40000000)) DrawTextW(D, t.c_str(), (int)t.size(), &r, (fl & ~DT_VCENTER) | DT_NOPREFIX);
    SelectObject(D, o); return k / S;
}
static float Width(const wstring &t, int size, int weight) { HGDIOBJ o = SelectObject(D, Fnt(size, weight)); SIZE s; GetTextExtentPoint32W(D, t.c_str(), (int)t.size(), &s); SelectObject(D, o); return s.cx / S; }
static void Round(GraphicsPath &p, float x, float y, float w, float h, float r) { x *= S; y *= S; w *= S; h *= S; r = std::min(r * S, std::min(w, h) / 2) * 2; p.AddArc(x, y, r, r, 180, 90); p.AddArc(x + w - r, y, r, r, 270, 90); p.AddArc(x + w - r, y + h - r, r, r, 0, 90); p.AddArc(x, y + h - r, r, r, 90, 90); p.CloseFigure(); }
static void Box(float x, float y, float w, float h, float r, COLORREF fill, bool stroke = false, float sw = 1) { GraphicsPath p; Round(p, x, y, w, h, r); if (stroke) { Pen n(GC(fill), sw * S); G->DrawPath(&n, &p); } else { SolidBrush b(GC(fill)); G->FillPath(&b, &p); } }
static void HLine(float x, float y, float w) { SolidBrush b(GC(P.line)); G->FillRectangle(&b, x * S, (REAL)lround(y * S), w * S, std::max(1.f, (float)floor(S))); }
static void Add(int id, float x, float y, float w, float h) { if (!dlg.on || id == D_YES || id == D_NO || id == B_MIN || id == B_CLOSE) hits.push_back({RectF(x * S, y * S, w * S, h * S), id, false}); }
static void Ring(int id, float x, float y, float w, float h, float r) { if (kbd && focus_ == id) Box(x - 3, y - 3, w + 6, h + 6, r + 3, P.acc, true, 2); }
static void Button(int id, float x, float y, float w, float h, const wstring &t, bool primary = true, bool on = true) {
    COLORREF f = primary ? P.btn : P.soft, k = primary ? P.btnInk : P.ink; if (on && hover == id) f = Mix(f, primary ? P.acc : P.ink, primary ? .45f : .08f); if (on && down == id) f = Mix(f, P.bg, .18f);
    if (!on) { f = P.soft; k = Mix(P.dim, P.bg, .35f); }
    Box(x, y, w, h, 8, f); Text(t, x, y, w, 15, 600, k, DT_CENTER | DT_SINGLELINE | DT_VCENTER, h); if (on) Add(id, x, y, w, h); Ring(id, x, y, w, h, 8);
}
static float Link(int id, float x, float y, const wstring &t, int size = 14) { float w = Width(t, size, 600); Text(t, x, y, w + 4, size, 600, hover == id ? P.ink : P.acc, DT_SINGLELINE); Add(id, x - 6, y - 5, w + 12, size + 16); Ring(id, x - 3, y - 1, w + 6, size + 7, 4); return w; }
static void Tick(float x, float y, float s, COLORREF c, float w = 2) { Pen p(GC(c), w * S); p.SetStartCap(LineCapRound); p.SetEndCap(LineCapRound); p.SetLineJoin(LineJoinRound); PointF q[3] = {PointF((x + s * .22f) * S, (y + s * .53f) * S), PointF((x + s * .43f) * S, (y + s * .73f) * S), PointF((x + s * .79f) * S, (y + s * .3f) * S)}; G->DrawLines(&p, q, 3); }
static void Check(int id, float x, float y, float w, const wstring &t, bool v) {
    if (v) { Box(x, y, 20, 20, 5, P.acc); Tick(x, y, 20, dark ? RGB(0, 0, 0) : RGB(255, 255, 255)); } else Box(x + .75f, y + .75f, 18.5f, 18.5f, 5, hover == id ? P.ink : P.dim, true, 1.5f);
    Text(t, x + 32, y - 1, w - 32, 14, 400, P.ink); Add(id, x - 4, y - 7, w + 4, 34); Ring(id, x, y, 20, 20, 5);
}
static void Toggle(int id, float x, float y, float w, const wstring &t, const wstring &d, bool v) {
    Text(t, x, y, w - 64, 15, 600, P.ink, DT_SINGLELINE | DT_END_ELLIPSIS); Text(d, x, y + 22, w - 64, 13, 400, P.dim, DT_SINGLELINE | DT_END_ELLIPSIS);
    float bx = x + w - 44, by = y + 8; Box(bx, by, 44, 24, 12, v ? P.acc : Mix(P.line, P.dim, hover == id ? .6f : .35f)); Box(bx + (v ? 23 : 3), by + 3, 18, 18, 9, v && dark ? RGB(0, 0, 0) : RGB(255, 255, 255)); Add(id, x - 8, y - 6, w + 16, 52); Ring(id, bx, by, 44, 24, 12);
}

// ---------------------------------------------------------------- le chat : il regarde la souris, cligne, et se remplit pendant l'installation
struct Cat { float px = 0, py = 0, lid = 1, fill = 1, wave = 0; ULONGLONG blink = 0; } cat;
// Couverture exacte de chaque pixel par un polygone (tampon de surfaces signées) : bords plus fins que GDI+ et ~20 fois moins de
// calcul que l'ancien dessin en 3x réduit. Le chat entier tient en moins d'une milliseconde, l'animation peut suivre l'écran.
struct Mask {
    int w = 0, h = 0, x0 = 0, y0 = 0, x1 = 0, y1 = 0; vector<float> a;
    void line(float ax, float ay, float bx, float by) {
        if (ay == by) return; float dir = 1; if (ay > by) { std::swap(ax, bx); std::swap(ay, by); dir = -1; }
        float dxdy = (bx - ax) / (by - ay), x = ax; if (ay < 0) x -= ay * dxdy;
        for (int y = std::max(0, (int)ay); y < std::min(h, (int)ceilf(by)); y++) {
            float *row = &a[(size_t)y * (w + 2)], dy = std::min(y + 1.f, by) - std::max((float)y, ay), nx = x + dxdy * dy, d = dy * dir, l = std::min(x, nx), r = std::max(x, nx); x = nx;
            l = std::max(0.f, std::min((float)w, l)); r = std::max(0.f, std::min((float)w, r)); int li = (int)l, ri = (int)ceilf(r);
            if (ri <= li + 1) { float m = .5f * (l + r) - li; row[li] += d - d * m; row[li + 1] += d * m; }
            else { float q = 1 / (r - l), f = l - li, a0 = .5f * q * (1 - f) * (1 - f), g = r - ri + 1, am = .5f * q * g * g; row[li] += d * a0;
                if (ri == li + 2) row[li + 1] += d * (1 - a0 - am);
                else { float a1 = q * (1.5f - f); row[li + 1] += d * (a1 - a0); for (int i = li + 2; i < ri - 1; i++) row[i] += d * q; float a2 = a1 + (ri - li - 3) * q; row[ri - 1] += d * (1 - a2 - am); }
                row[ri] += d * am; }
        }
    }
    template <class F> void poly(int W, int H, const float *p, size_t n, F tr) {
        w = W; h = H; a.assign((size_t)(w + 2) * h, 0); float lx = 1e9f, ly = 1e9f, hx = -1e9f, hy = -1e9f; PointF f, q; n /= 2;
        for (size_t i = 0; i <= n; i++) { PointF c = tr(p[i % n * 2], p[i % n * 2 + 1]); if (i) line(q.X, q.Y, c.X, c.Y); q = c; lx = std::min(lx, c.X); ly = std::min(ly, c.Y); hx = std::max(hx, c.X); hy = std::max(hy, c.Y); }
        x0 = std::max(0, (int)lx - 1); y0 = std::max(0, (int)ly - 1); x1 = std::min(w, (int)hx + 2); y1 = std::min(h, (int)hy + 2);
        for (int y = y0; y < y1; y++) { float s = 0, *row = &a[(size_t)y * (w + 2)]; for (int x = 0; x < x1; x++) { s += row[x]; row[x] = std::min(1.f, fabsf(s)); } }
    }
    float at(int x, int y) const { return x >= x0 && x < x1 && y >= y0 && y < y1 ? a[(size_t)y * (w + 2) + x] : 0; }
};
#define POLY(m, p, f) m.poly(bw, bh, p, sizeof p / sizeof *p, f)
static RECT catBox;      // où le chat vient d'être dessiné, en pixels
static void DrawCat(float cx, float cy, float size) {
    const int bw = (int)((size + 40) * S), bh = (int)((size * .78f + 30) * S), ox = (int)((cx - size / 2 - 20) * S), oy = (int)((cy - size * .39f - 15) * S);
    static Mask head, part, slit; static vector<float> t, v, b; static vector<DWORD> px; size_t n = (size_t)bw * bh; if (G) G->Flush(FlushIntentionSync);
    const float k = size * S / 440, mx = bw / 2.f + cat.px * 5 * S, my = bh / 2.f + cat.py * 4 * S, lid = std::max(.07f, cat.lid), E = 46, EB = 52;
    auto base = [&](float x, float y) { return PointF((x - 256) * k + mx, (y - 266) * k + my); };
    auto eye = [&](float x, float y) { return base(x, 322 + (y - 322) * lid); };
    auto pupil = [&](float x, float y) { return eye(x + cat.px * 20 - 2, y + cat.py * 5); };
    t.assign(n, 0); b.assign(n, 0);                     // rouge = vert dans t, bleu dans b
    POLY(head, CAT_HEAD, base); bool full = cat.fill >= .999f; v.assign(bw, -1);
    if (!full) { float top = 424 - 318 * cat.fill; for (int x = 0; x < bw; x++) { float u = (x + .5f - mx) / k + 256; v[x] = (top + 5 * sinf(u * .035f + cat.wave) + 2.5f * sinf(u * .071f - cat.wave * 1.6f) - 266) * k + my; } }
    for (int y = head.y0; y < head.y1; y++) for (int x = head.x0; x < head.x1; x++) { float c = head.at(x, y); if (c <= 0) continue; float q = full ? 1 : std::max(0.f, std::min(1.f, y + 1 - v[x])); size_t i = (size_t)y * bw + x; t[i] = c * (E + (255 - E) * q); b[i] = c * (EB + (255 - EB) * q); }
    auto cut = [&](const Mask &m) { for (int y = m.y0; y < m.y1; y++) for (int x = m.x0; x < m.x1; x++) { float c = 1 - m.at(x, y); size_t i = (size_t)y * bw + x; t[i] *= c; b[i] *= c; } };
    POLY(part, CAT_CROSS, base); cut(part); POLY(part, CAT_NOSE, base); cut(part); POLY(part, CAT_EYE, eye); cut(part);
    if (lid > .25f) { POLY(slit, CAT_SLIT, pupil); bool lit = cat.fill > .42f || page != WORK; for (int y = slit.y0; y < slit.y1; y++) for (int x = slit.x0; x < slit.x1; x++) { float c = slit.at(x, y) * part.at(x, y); size_t i = (size_t)y * bw + x; t[i] += c * (lit ? 255 : E); b[i] += c * (lit ? 255 : EB); } }
    px.resize(n); for (size_t i = 0; i < n; i++) { unsigned q = (unsigned)std::min(255.f, t[i] + .5f), z = (unsigned)std::min(255.f, b[i] + .5f); px[i] = q << 16 | q << 8 | z; }
    BITMAPINFO bi = {}; bi.bmiHeader = {sizeof(BITMAPINFOHEADER), bw, -bh, 1, 32, BI_RGB}; SetDIBitsToDevice(D, ox, oy, bw, bh, 0, 0, 0, bh, px.data(), &bi, DIB_RGB_COLORS); catBox = {ox, oy, ox + bw, oy + bh};
}
static double Now() { static LARGE_INTEGER f; if (!f.QuadPart) QueryPerformanceFrequency(&f); LARGE_INTEGER c; QueryPerformanceCounter(&c); return (double)c.QuadPart / f.QuadPart; }
static float Ease(float dt, float tau) { return 1 - expf(-dt / tau); }      // même vitesse à 60, 144 ou 240 images par seconde
static bool CatStep(float dt) {      // vrai si le dessin a changé
    POINT m; RECT r; GetCursorPos(&m); GetWindowRect(g_wnd, &r); float cx = r.left + (mode == LAUNCH ? WW / 2.f : LW / 2.f) * S, cy = r.top + 250 * S, dx = (m.x - cx) / (420 * S), dy = (m.y - cy) / (360 * S);
    float l = sqrtf(dx * dx + dy * dy); if (l > 1) { dx /= l; dy /= l; } static Cat o; if (motion) { cat.px += (dx - cat.px) * Ease(dt, .143f); cat.py += (dy - cat.py) * Ease(dt, .143f); }
    ULONGLONG t = GetTickCount64(); static double blink; double now = Now(); if (!cat.blink) { cat.blink = t; blink = now + 1.8; } float open = mode == UNINSTALL ? .5f : page == FAIL ? .4f : 1;
    if (motion && now > blink) { float q = (float)(now - blink) / .18f; if (q >= 1) blink = now + 2.6 + (t * 7919) % 3800 / 1000.; else open *= .5f + .5f * cosf(q * 6.2832f); cat.lid = open; } else cat.lid += (open - cat.lid) * Ease(dt, .07f);
    double ov; { Lock k; ov = g.overall; } bool work = page == WORK && mode != UNINSTALL; float target = work ? (float)ov : page == FAIL && mode != UNINSTALL ? shown : 1;
    if (work) { shown += (target - shown) * Ease(dt, .45f); if (fabsf(target - shown) < .0002f) shown = target; cat.fill = shown; if (motion) cat.wave = fmodf(cat.wave + 3 * dt, 31.4159f); } else cat.fill += (target - cat.fill) * Ease(dt, .2f);
    if (cat.fill > .9985f && !work) cat.fill = 1;
    bool c = fabsf(o.px - cat.px) + fabsf(o.py - cat.py) > .0012f || fabsf(o.lid - cat.lid) > .003f || o.fill != cat.fill || (work && motion); if (c) o = cat; return c;
}
static void DrawLeft() {
    SolidBrush b(GC(NIGHT)); G->FillRectangle(&b, 0.f, 0.f, (REAL)LW * S, (REAL)HH * S); DrawCat(LW / 2.f, 252, 272);
    Text(L"NoctysAI", 32, HH - 74.f, 200, 17, 600, RGB(255, 255, 255), DT_SINGLELINE); Text(L"Version " + (mode == UNINSTALL ? relOld : relNew) + L". Créé avec Claude, prompté par imnoctys.", 32, HH - 48.f, 300, 12, 400, RGB(150, 150, 160), DT_SINGLELINE);
}

// ---------------------------------------------------------------- ouverture
static DWORD WINAPI OldLaunch(void *p) { return LaunchThread(p); }      // secours : fenêtre Python, ou navigateur
static DWORD WINAPI NativeLaunch(void *) {
    { Lock l; g.phase = RUNNING; g.indet = true; g.label = L"Ouverture"; g.log = C.dir + L"\\logs\\app.log"; } Ping(); g_root = C.dir;
    string cfg = ReadAll(C.dir + L"\\config.yaml"); size_t k = cfg.find("\n  port:"); if (k != string::npos) { int v = atoi(cfg.c_str() + k + 8); if (v > 0) g_web = v; }
    if (!LoadWebView(C.dir)) return LaunchThread(nullptr);
    DWORD pid = 0; if (!StartApp(C.dir, &pid, &g_helper, L" --hote " + std::to_wstring(GetCurrentProcessId()))) { Finish(FAILED, L"Le programme n'a pas pu démarrer. Relance le Setup pour réparer NoctysAI."); return 0; }
    string o; for (int i = 0; i < 1800; i++) {
        if (HttpLocal(g_web, "GET", "/health", "", o) == 200 && o.find("\"routes\"") != string::npos && HttpLocal(g_web, "POST", "/app/opening", "{}", o) != 503) { PostMessageW(g_wnd, READY, 2, 0); return 0; }      // 503 : l'ancienne session se ferme encore, app.py attend et relance
        if (WaitForSingleObject(g_helper, 100) == WAIT_OBJECT_0) { DWORD c = 0; GetExitCodeProcess(g_helper, &c); if (c) { wstring why = LastError(C.dir + L"\\logs\\app.log"); Finish(FAILED, L"NoctysAI s'est arrêtée au démarrage (code " + std::to_wstring(c) + L"). " + (why.empty() ? L"Relance le Setup pour la réparer." : why)); return 0; } }
        if (i == 60) Say(L"Encore un instant"); if (i == 200) Say(L"Le premier lancement est plus long");
    }
    Finish(FAILED, L"Le serveur de NoctysAI ne répond pas après trois minutes. Ouvre le journal : il dit ce qui bloque."); return 0;
}

// ---------------------------------------------------------------- pages
static const float X = LW + 48, CW = 504;
static float Head(const wstring &t, const wstring &s) { float y = 58 + Text(t, X, 58, CW, 28, 600, P.ink) + 6; return s.empty() ? y : y + Text(s, X, y, CW, 14, 400, P.dim); }
static void Row(float y, const wstring &k, const wstring &v, const wstring &d, int id, const wstring &act, bool bad = false) {
    float aw = id ? Width(act, 14, 600) + 16 : 0; Text(k, X, y + 1, 86, 14, 400, P.dim, DT_SINGLELINE); Text(v, X + 92, y, CW - 92 - aw, 15, 600, P.ink, DT_SINGLELINE | DT_PATH_ELLIPSIS | DT_END_ELLIPSIS); Text(d, X + 92, y + 22, CW - 92 - aw, 13, 400, bad ? P.bad : P.dim, DT_SINGLELINE | DT_END_ELLIPSIS); if (id) Link(id, X + CW - aw + 16, y + 1, act);
}
static wstring ModelsDisk() { wstring m = Env(L"OLLAMA_MODELS"); return m.empty() ? Env(L"USERPROFILE") : m; }
static bool Room(wstring &why) {
    double a = FreeGB(C.dir), b = FreeGB(ModelsDisk()), need = C.model.size * 1.05 + 1; bool same = !_wcsnicmp(C.dir.c_str(), ModelsDisk().c_str(), 2);
    if (a >= 0 && a < (same ? need + 1.5 : 1.5)) { why = L"Pas assez de place : " + Num(a, 1) + L" Go libres, il en faut " + Num(same ? need + 1.5 : 1.5, 1); return false; }
    if (b >= 0 && b < need) { why = L"Pas assez de place sur " + ModelsDisk().substr(0, 2) + L" pour ce modèle : " + Num(b, 1) + L" Go libres"; return false; }
    why = Num(a, 0) + L" Go libres"; return true;
}
static wstring OptText() { vector<wstring> o; if (C.desktop) o.push_back(L"icône sur le bureau"); if (C.autostart) o.push_back(L"ouverture avec Windows"); if (C.background) o.push_back(L"arrière-plan"); if (C.dev) o.push_back(L"Git et Node.js"); if (C.docker) o.push_back(L"Docker"); if (C.noctys) o.push_back(L"famille NoctysIA"); wstring s; for (auto &x : o) s += (s.empty() ? L"" : L", ") + x; if (s.empty()) return L"Aucune"; s[0] = (wchar_t)(INT_PTR)CharUpperW((LPWSTR)(INT_PTR)s[0]); return s; }

static void PageHome() {
    if (mode == UNINSTALL) {
        Head(L"Désinstaller NoctysAI", L"Le programme et ses raccourcis seront retirés. Les modèles d'Ollama restent sur ton PC.");
        Row(170, L"Dossier", C.dir, L"NoctysAI " + relOld, 0, L""); HLine(X, 226, CW);
        Toggle(O_FIRST + 8, X, 246, CW, L"Garder mes données", L"Conversations, mémoire et fichiers, rangés dans Documents", C.keep);
        if (!C.keep) Text(L"Tes conversations, ta mémoire et tes fichiers seront effacés. Tu ne pourras pas les récupérer.", X, 312, CW, 14, 600, P.bad);
        Button(B_MAIN, X, 496, 330, 48, C.keep ? L"Désinstaller" : L"Désinstaller et tout effacer"); Button(B_QUIT, X + 342, 496, CW - 342, 48, L"Annuler", false); return;
    }
    if (mode == UPDATE) {
        int c = verOld.compare(verNew); Head(c < 0 ? L"Mets à jour NoctysAI" : c == 0 ? L"Répare NoctysAI" : L"Reviens à la version " + relNew, c < 0 ? L"Tu passes de la version " + relOld + L" à la " + relNew + L". Tout ce qui t'appartient est gardé." : c == 0 ? L"La version " + relNew + L" est déjà installée. Ses fichiers seront remis à neuf, tes données ne bougent pas." : L"Une version plus récente (" + relOld + L") est installée. Tes données ne bougent pas.");
        float y = 164; if (c < 0 && !news.empty()) { for (auto &n : news) { Tick(X - 2, y, 18, P.acc); y += Text(n, X + 28, y, CW - 28, 14, 400, P.ink) + 11; if (y > 372) break; } } 
        y = std::max(y + 8, 290.f); HLine(X, y, CW); Row(y + 18, L"Dossier", C.dir, L"Une copie de la version actuelle est gardée au cas où", B_DIR, L"Changer");
        Button(B_MAIN, X, 496, CW, 48, c < 0 ? L"Mettre à jour" : c == 0 ? L"Réparer" : L"Installer cette version"); return;
    }
    Head(L"Installe NoctysAI", L"Ton IA personnelle, sur ton ordinateur. Sans compte ni abonnement."); wstring why; bool room = Room(why);
    Row(150, L"Modèle", C.model.title + (C.model.variant.empty() ? L"" : L", " + C.model.variant), (C.model.best ? L"Conseillé pour ton PC, " : L"") + Num(C.model.size, 1) + L" Go" + (C.model.unc ? L", sans filtre" : L""), B_MODEL, L"Changer"); HLine(X, 208, CW);
    Row(222, L"Dossier", C.dir, why, C.source.empty() ? B_DIR : 0, L"Changer", !room); HLine(X, 280, CW); Row(294, L"Options", OptText(), L"Tout se change aussi plus tard, dans les réglages", B_OPT, L"Changer"); HLine(X, 352, CW);
    Check(K_ADULT, X, 374, CW, L"J'ai 18 ans ou plus", adult); Check(K_LEGAL, X, 408, CW - 56, L"J'accepte les conditions et la politique de confidentialité", legal); Link(B_READ, X + CW - Width(L"Lire", 14, 600), 408, L"Lire");
    Button(B_MAIN, X, 460, CW, 48, L"Installer", true, adult && legal && room);
    Text(adult && legal ? L"Environ " + Num(C.model.size + .8, 1) + L" Go à télécharger. Tu peux continuer à utiliser ton PC pendant ce temps." : L"Coche les deux cases pour continuer.", X, 522, CW, 13, 400, P.dim, DT_CENTER | DT_SINGLELINE);
}
static void ScrollArea(float y, float h, float total) {
    scrollMax = std::max(0.f, total - h); scroll_ = std::max(0.f, std::min(scroll_, scrollMax)); if (scrollMax <= 0) return;
    float bh = std::max(36.f, h * h / total), by = y + (h - bh) * scroll_ / scrollMax; Box(X + CW + 14, by, 5, bh, 2.5f, dragBar ? P.dim : Mix(P.line, P.dim, .4f));
}
static void Clip(float y, float h) { G->Flush(FlushIntentionSync); G->SetClip(RectF((X - 14) * S, y * S, (CW + 26) * S, h * S)); HRGN r = CreateRectRgn((X - 14) * S, y * S, (X + CW + 12) * S, (y + h) * S); SelectClipRgn(D, r); DeleteObject(r); }
static void Unclip() { G->Flush(FlushIntentionSync); G->ResetClip(); SelectClipRgn(D, nullptr); }
static void PageModels() {
    Head(L"Choisis le modèle", pc.vram > 0 ? pc.gpu + L", " + Num(pc.vram, 0) + L" Go de mémoire graphique et " + Num(pc.ram, 0) + L" Go de RAM" : L"Pas de carte graphique dédiée : prends un petit modèle, " + Num(pc.ram, 0) + L" Go de RAM");
    const float y0 = 138, h = 344, rh = 66; size_t n0 = hits.size(); Clip(y0, h); float y = y0 - scroll_;
    for (size_t i = 0; i < models.size(); i++, y += rh) {
        if (y > y0 + h || y + rh < y0) continue; auto &m = models[i]; int id = M_FIRST + (int)i; bool on = m.name == C.model.name;
        if (on || hover == id) Box(X - 12, y + 2, CW + 20, rh - 4, 8, P.soft); if (on) Box(X, y + 23, 20, 20, 10, P.acc), Box(X + 6, y + 29, 8, 8, 4, dark ? RGB(0, 0, 0) : RGB(255, 255, 255)); else Box(X + .75f, y + 23.75f, 18.5f, 18.5f, 10, P.dim, true, 1.5f);
        wstring s = Num(m.size, 1) + L" Go"; Text(m.title + (m.variant.empty() ? L"" : L", " + m.variant), X + 34, y + 12, CW - 110, 15, 600, P.ink, DT_SINGLELINE | DT_END_ELLIPSIS); Text(s, X + CW - 80, y + 13, 74, 14, 400, P.dim, DT_RIGHT | DT_SINGLELINE);
        Text((m.best ? L"Conseillé. " : L"") + wstring(m.unc ? L"Sans filtre. " : L"") + m.fit, X + 34, y + 34, CW - 44, 13, 400, m.best ? P.acc : P.dim, DT_SINGLELINE | DT_END_ELLIPSIS); Add(id, X - 12, y + 2, CW + 20, rh - 4); Ring(id, X, y + 23, 20, 20, 10);
    }
    Unclip(); RectF v((X - 14) * S, y0 * S, (CW + 26) * S, h * S); for (size_t i = n0; i < hits.size(); i++) hits[i].r.Intersect(v); ScrollArea(y0, h, models.size() * rh); Button(B_BACK, X, 504, CW, 48, L"Valider");
}
struct Opt { const wchar_t *t, *d; bool *v; };
static vector<Opt> Opts() {
    static wstring nd; static const bool hd = !FindExe(L"docker").empty(), hg = !FindExe(L"git").empty() && !FindExe(L"node").empty(); nd = L"Des modèles sans filtre en plus : " + noctysList; vector<Opt> o = {{L"Icône sur le bureau", L"NoctysAI est aussi dans le menu Démarrer", &C.desktop}, {L"Ouvrir avec Windows", L"NoctysAI démarre quand tu allumes ton PC", &C.autostart},
        {L"Rester en arrière-plan", L"Fermer la fenêtre n'arrête pas l'IA : elle répond plus vite ensuite", &C.background}, {L"Git et Node.js", hg ? L"Déjà sur ton PC. Pour les plugins et les connexions à d'autres services" : L"Pour les plugins et les connexions à d'autres services", &C.dev}, {L"Machine virtuelle et sandbox", hd ? L"Utilise Docker Desktop, déjà sur ton PC. Ajoute quelques minutes" : L"Installe Docker Desktop : long, et demande un redémarrage", &C.docker}};
    if (!noctysList.empty()) o.push_back({L"Famille NoctysIA", nd.c_str(), &C.noctys}); return o;
}
static void PageOptions() { Head(L"Options", L""); auto o = Opts(); float y = 122; for (size_t i = 0; i < o.size(); i++, y += 61) { if (i) HLine(X, y - 10, CW); Toggle(O_FIRST + (int)i, X, y, CW, o[i].t, o[i].d, *o[i].v); } Button(B_BACK, X, 504, CW, 48, L"Valider"); }
static void PageReader() {
    Text(docs[doc].first, X, 58, CW, 24, 600, P.ink, DT_SINGLELINE | DT_END_ELLIPSIS); float x = X; const wchar_t *sh[] = {L"Conditions", L"Confidentialité", L"Licences", L"MIT", L"Crédits"};
    for (int i = 0; i < (int)docs.size() && i < 5; i++) { float w = Width(sh[i], 14, 600); int id = T_FIRST + i; Text(sh[i], x, 102, w + 4, 14, 600, i == doc ? P.ink : hover == id ? P.ink : P.dim, DT_SINGLELINE); if (i == doc) Box(x, 126, w, 3, 1.5f, P.acc); Add(id, x - 8, 94, w + 16, 36); Ring(id, x - 2, 100, w + 4, 22, 4); x += w + 26; }
    HLine(X, 128.5f, CW); const float y0 = 130, h = 356; static int hd = -1; static float hh, hs; if (hd != doc || hs != S) { hd = doc; hs = S; hh = Text(docs[doc].second, X, 0, CW - 6, 14, 400, P.ink, DT_WORDBREAK | 0x40000000); }
    Clip(y0, h); Text(docs[doc].second, X, y0 + 14 - scroll_, CW - 6, 14, 400, P.ink); Unclip(); ScrollArea(y0, h, hh + 28); Button(B_BACK, X, 504, CW, 48, L"Retour");
}
static void Bar(float y, float v, bool indet) {
    Box(X, y, CW, 6, 3, P.line); if (indet) { float t = (float)fmod(Now() / 1.5, 1.), a = std::max(0.f, t * 1.4f - .4f), b = std::min(1.f, t * 1.4f); if (b > a + .015f) Box(X + CW * a, y, CW * (b - a), 6, 3, P.acc); } else if (v > .012f) Box(X, y, CW * v, 6, 3, P.acc);
}
// Barre et anneau sont redessinés seuls à chaque image ; le reste de la page seulement quand un texte change.
static float barY = -1, spinX = -1, spinY = -1, listY; static bool barWait, listMove; static const float LT = 226, LH = 34; static const int ROWS = 8;
static void Spinner(float x, float y) { float q = (float)fmod(Now() / .9, 1.) * 360, z = 210 + 60 * sinf((float)fmod(Now(), 6.2832) * 2); Pen p(GC(P.acc), 2 * S); p.SetStartCap(LineCapRound); p.SetEndCap(LineCapRound); G->DrawArc(&p, (x + 2) * S, (y + 2) * S, 14 * S, 14 * S, q, z); }
static wstring Took(int s) { if (s < 1) return L""; if (s < 60) return std::to_wstring(s) + L" s"; return std::to_wstring(s / 60) + L" min" + (s % 60 ? L" " + std::to_wstring(s % 60) + L" s" : L""); }
static void PageWork() {
    vector<Step> st; wstring t, l, e; { Lock k; st = g.steps; t = g.title; l = g.label; e = g.eta; } barY = spinX = -1;
    if (mode == UNINSTALL) { Head(L"Désinstallation", l); barY = 170; barWait = true; Bar(170, 0, true); return; }
    Text(std::to_wstring((int)(shown * 100 + .5f)) + L" %", X - 3, 44, 240, 60, 300, P.ink, DT_SINGLELINE); Text(e, X + 240, 92, CW - 240, 14, 400, P.dim, DT_RIGHT | DT_SINGLELINE);
    barY = 134; barWait = false; Bar(134, shown, false);
    Text(t.empty() ? L"Préparation" : t, X, 154, CW, 17, 600, P.ink, DT_SINGLELINE | DT_END_ELLIPSIS); Text(l, X, 180, CW, 14, 400, P.dim, DT_SINGLELINE | DT_END_ELLIPSIS); HLine(X, 212, CW);
    // La liste glisse pour garder l'étape en cours en vue ; elle est coupée net à ses bords.
    HRGN clip = CreateRectRgn((int)((X - 4) * S), (int)(LT * S), (int)((X + CW + 4) * S), (int)((LT + ROWS * LH) * S)); G->Flush(FlushIntentionSync); SelectClipRgn(D, clip); GraphicsState gs = G->Save(); G->SetClip(RectF((X - 4) * S, (REAL)(int)(LT * S), (CW + 8) * S, ROWS * LH * S));
    for (int i = 0; i < (int)st.size(); i++) {
        float y = LT + 6 + i * LH - listY; if (y < LT - LH || y > LT + ROWS * LH) continue;
        auto &s = st[i]; bool run = s.status == L"run", pend = s.status == L"pending", skip = s.status == L"skip", bad = s.status == L"fail" || s.status == L"warn";
        if (run) { spinX = X; spinY = y; Spinner(X, y); } else if (pend) Box(X + 6, y + 6, 6, 6, 3, P.line); else if (bad) Text(L"!", X, y - 2, 18, 15, 700, P.bad, DT_CENTER | DT_SINGLELINE); else Tick(X, y, 18, skip ? P.dim : P.acc);
        float w = Width(s.title, 14, run ? 600 : 400); Text(s.title, X + 30, y - 1, CW - 30, 14, run ? 600 : 400, pend ? P.dim : P.ink, DT_SINGLELINE | DT_END_ELLIPSIS);
        if (!pend && !run && CW - 54 - w > 60) Text(s.detail.empty() ? Took(s.took) : s.detail, X + 54 + w, y, CW - 54 - w, 13, 400, bad ? P.bad : P.dim, DT_SINGLELINE | DT_END_ELLIPSIS | DT_RIGHT);
    }
    G->Flush(FlushIntentionSync); G->Restore(gs); SelectClipRgn(D, nullptr); DeleteObject(clip);
    if (spinX >= 0 && (spinY < LT || spinY + 18 > LT + ROWS * LH)) spinX = -1;
    static const wchar_t *tips[] = {L"Ctrl+Alt+N fait apparaître NoctysAI, où que tu sois.", L"Ctrl+K cherche dans toutes tes conversations.", L"Tes conversations restent sur ton ordinateur.", L"Échap arrête tout de suite ce que l'IA fait sur ton PC.", L"Réglages, Téléphone : parle à ton IA depuis ton canapé.", L"Tu peux réduire cette fenêtre, l'installation continue."};
    if (mode == INSTALL) { Text(tips[GetTickCount64() / 9000 % 6], X, 536, CW - 80, 13, 400, P.dim, DT_SINGLELINE | DT_END_ELLIPSIS); Link(B_STOP, X + CW - Width(L"Arrêter", 14, 600), 535, L"Arrêter"); }
}
static bool ListStep(float dt) {      // glisse la liste vers l'étape en cours
    int cur = 0, n; { Lock k; n = (int)g.steps.size(); for (int i = 0; i < n; i++) if (g.steps[i].status != L"pending") cur = i; }
    float to = std::max(0, std::min(cur - 4, n - ROWS)) * LH, was = listY; listY += (to - listY) * (motion ? Ease(dt, .16f) : 1); if (fabsf(to - listY) < .4f) listY = to; return listY != was;
}
static void PageDone() {
    if (mode == UNINSTALL) { wstring l; { Lock k; l = g.label; } Head(L"NoctysAI est désinstallée", l.empty() ? L"Tu peux la réinstaller quand tu veux." : L"Tes données sont dans " + l); Button(B_QUIT, X, 496, CW, 48, L"Fermer"); return; }
    Head(mode == UPDATE ? L"NoctysAI est à jour" : L"NoctysAI est prête", mode == UPDATE ? L"Version " + relNew + L" installée." : L"Écris-lui « Bonjour » : elle se présente et te montre ce qu'elle sait faire.");
    float y = 178; vector<Step> st; { Lock k; st = g.steps; } int warn = 0;
    for (auto &s : st) if (s.status == L"warn" && warn < 3) { if (!warn++) { Text(L"À finir plus tard", X, y, CW, 15, 600, P.ink, DT_SINGLELINE); y += 28; } y += Text(s.title + L" : " + s.detail, X, y, CW, 13, 400, P.dim, DT_WORDBREAK | DT_END_ELLIPSIS, 52) + 10; }
    if (!warn) { struct { const wchar_t *k, *d; } a[] = {{L"Ctrl+Alt+N", L"faire apparaître NoctysAI"}, {L"Ctrl+K", L"chercher partout"}, {L"Échap", L"arrêter l'IA quand elle agit sur ton PC"}}; for (auto &r : a) { Text(r.k, X, y, 130, 15, 600, P.ink, DT_SINGLELINE); Text(r.d, X + 134, y, CW - 134, 15, 400, P.dim, DT_SINGLELINE); y += 26; HLine(X, y + 6, CW); y += 20; } }
    Button(B_MAIN, X, 496, 330, 48, L"Ouvrir NoctysAI"); Button(B_QUIT, X + 342, 496, CW - 342, 48, L"Fermer", false);
}
static void PageFail() {
    wstring e; { Lock k; e = g.error; } bool c = false; { Lock k; c = g.phase == CANCELLED; }
    float y = 26 + Head(c ? L"Installation arrêtée" : mode == UPDATE ? L"La mise à jour n'a pas abouti" : mode == UNINSTALL ? L"La désinstallation n'est pas complète" : L"L'installation n'a pas abouti", c ? L"Ce qui est déjà téléchargé est gardé : la prochaine fois ira plus vite." : e);
    if (!c) Text(mode == INSTALL ? L"Réessayer reprend là où ça s'est arrêté. Si l'erreur revient, le journal dit ce qui bloque." : L"Si l'erreur revient, le journal dit ce qui bloque.", X, y, CW, 14, 400, P.dim); if (!c) Link(B_LOG, X, y + 58, L"Ouvrir le journal");
    Button(B_MAIN, X, 496, 330, 48, c ? L"Reprendre" : L"Réessayer"); Button(B_QUIT, X + 342, 496, CW - 342, 48, L"Fermer", false);
}
static void DrawDlg() {
    SolidBrush v(GC(P.bg, 225)); G->FillRectangle(&v, (REAL)LW * S, 36 * S, (WW - LW) * S, (HH - 36) * S); float h = Text(dlg.text, 0, 0, CW - 56, 14, 400, P.dim, DT_WORDBREAK | 0x40000000), H = h + 142, y = (HH - H) / 2;
    Box(X, y, CW, H, 12, P.bg); Box(X, y, CW, H, 12, P.line, true); Text(dlg.title, X + 28, y + 24, CW - 56, 18, 600, P.ink); Text(dlg.text, X + 28, y + 56, CW - 56, 14, 400, P.dim);
    if (dlg.yes.empty()) { Button(D_NO, X + 28, y + H - 64, CW - 56, 40, dlg.no); return; }
    float w = (CW - 68) / 2; Button(D_YES, X + 28, y + H - 64, w, 40, dlg.yes, false); Button(D_NO, X + 40 + w, y + H - 64, w, 40, dlg.no);
}
static void DrawRight() {
    SolidBrush b(GC(P.bg)); G->FillRectangle(&b, (REAL)LW * S, 0.f, (WW - LW) * S + 1, HH * S + 1);
    switch (page) { case HOME: PageHome(); break; case MODELS: PageModels(); break; case OPTIONS: PageOptions(); break; case READER: PageReader(); break; case WORK: PageWork(); break; case DONE: PageDone(); break; case FAIL: PageFail(); break; }
    if (dlg.on) DrawDlg();
    for (int i = 0; i < 2; i++) { float x = WW - 92.f + i * 46; int id = i ? B_CLOSE : B_MIN; bool h = hover == id; if (h) { SolidBrush q(GC(i ? RGB(196, 43, 28) : P.soft)); G->FillRectangle(&q, x * S, 0.f, 46 * S, 34 * S); } Pen p(GC(h && i ? RGB(255, 255, 255) : P.ink), S); float a = (x + 18) * S, t = 12 * S, k = 10 * S; if (i) { G->DrawLine(&p, a, t, a + k, t + k); G->DrawLine(&p, a + k, t, a, t + k); } else G->DrawLine(&p, a, t + k / 2, a + k, t + k / 2); Add(id, x, 0, 46, 34); }
}
static float splashBar = -1;
static void SplashBar() { float t = (float)fmod(Now() / 1.3, 1.), a = std::max(0.f, t * 1.5f - .5f), z = std::min(1.f, t * 1.5f); Box(WW / 2 - 60.f, splashBar, 120, 3, 1.5f, RGB(46, 46, 52)); if (z > a + .03f) Box(WW / 2 - 60 + 120 * a, splashBar, 120 * (z - a), 3, 1.5f, RGB(255, 255, 255)); }
static void DrawSplash() {
    splashBar = -1;
    SolidBrush b(GC(NIGHT)); G->FillRectangle(&b, 0.f, 0.f, WW * S + 1, HH * S + 1); wstring l, e; Phase ph; { Lock k; l = g.label; e = g.error; ph = g.phase; } DrawCat(WW / 2.f, ph == FAILED ? 92.f : 134.f, ph == FAILED ? 130.f : 196.f);
    if (ph == FAILED) { Text(e, 40, 168, WW - 80.f, 14, 400, RGB(235, 235, 240), DT_CENTER | DT_WORDBREAK); Pal sv = P; P.soft = RGB(38, 38, 44); P.ink = RGB(255, 255, 255); P.btn = RGB(255, 255, 255); P.btnInk = 0; Button(B_LOG, 40, HH - 66.f, 164, 40, L"Ouvrir le journal", false); Button(B_QUIT, 216, HH - 66.f, 164, 40, L"Fermer"); P = sv; return; }
    Text(l, 0, HH - 58.f, (float)WW, 14, 400, RGB(170, 170, 180), DT_CENTER | DT_SINGLELINE); splashBar = HH - 26.f; SplashBar();
}
static void MakeBack(HDC h) { if (back) { DeleteDC(back); DeleteObject(backB); DeleteDC(old); DeleteObject(oldB); } back = CreateCompatibleDC(h); backB = CreateCompatibleBitmap(h, WW * S + 1, HH * S + 1); SelectObject(back, backB); old = CreateCompatibleDC(h); oldB = CreateCompatibleBitmap(h, WW * S + 1, HH * S + 1); SelectObject(old, oldB); dirtyL = dirtyR = true; }
static void Paint(HWND w) {
    PAINTSTRUCT ps; HDC h = BeginPaint(w, &ps); if (!back) MakeBack(h);
    if (dirtyL || dirtyR) { D = back; Graphics gr(back); gr.SetSmoothingMode(SmoothingModeAntiAlias); gr.SetPixelOffsetMode(PixelOffsetModeHalf); G = &gr; if (mode == LAUNCH) { hits.clear(); DrawSplash(); } else { if (dirtyR) { hits.clear(); DrawRight(); } if (dirtyL) DrawLeft(); } gr.Flush(FlushIntentionSync); G = nullptr; dirtyL = dirtyR = false; }
    int lw = LW * S, rw = WW * S - lw + 1, hh = HH * S + 1; float t = slide ? (GetTickCount64() - slide) / 200.f : 1;
    if (t < 1 && mode != LAUNCH) {      // changement de page : fondu
        HDC m = CreateCompatibleDC(h); HBITMAP b = CreateCompatibleBitmap(h, rw, hh); SelectObject(m, b); BitBlt(m, 0, 0, rw, hh, old, lw, 0, SRCCOPY); float k = 1 - (1 - t) * (1 - t); BLENDFUNCTION f = {AC_SRC_OVER, 0, (BYTE)(255 * k), 0}; AlphaBlend(m, 0, 0, rw, hh, back, lw, 0, rw, hh, f);
        BitBlt(h, 0, 0, lw, hh, back, 0, 0, SRCCOPY); BitBlt(h, lw, 0, rw, hh, m, 0, 0, SRCCOPY); DeleteDC(m); DeleteObject(b);
    } else { slide = 0; BitBlt(h, 0, 0, WW * S + 1, hh, back, 0, 0, SRCCOPY); }
    EndPaint(w, &ps);
}
// Une image de l'animation : seuls les petits morceaux qui bougent sont redessinés puis copiés à l'écran.
static double lastFrame; static int frames; static double worst, busy;
static void Frame() {
    double now = Now(); float dt = (float)std::min(.1, now - lastFrame); lastFrame = now; if (!back || IsIconic(g_wnd)) { Lock k; shown = (float)g.overall; return; }
    int pct = (int)(shown * 100 + .5f); bool cat_ = CatStep(dt), work = page == WORK && mode != LAUNCH; static ULONGLONG tip; ULONGLONG q = GetTickCount64() / 9000;
    if (work && (ListStep(dt) || pct != (int)(shown * 100 + .5f) || tip != q)) { tip = q; dirtyR = true; }
    if (dirtyL || dirtyR || slide) { InvalidateRect(g_wnd, nullptr, FALSE); UpdateWindow(g_wnd); if (dirtyL || dirtyR) return; }
    if (slide) return; HDC h = GetDC(g_wnd); D = back; auto show = [&](float x, float y, float w, float hh) { int a = (int)floorf(x * S), b = (int)floorf(y * S), c = (int)ceilf((x + w) * S), d = (int)ceilf((y + hh) * S); BitBlt(h, a, b, c - a, d - b, back, a, b, SRCCOPY); };
    if (cat_) { DrawCat(mode == LAUNCH ? WW / 2.f : LW / 2.f, mode == LAUNCH ? (splashBar < 0 ? 92.f : 134.f) : 252, mode == LAUNCH ? (splashBar < 0 ? 130.f : 196.f) : 272); BitBlt(h, catBox.left, catBox.top, catBox.right - catBox.left, catBox.bottom - catBox.top, back, catBox.left, catBox.top, SRCCOPY); }
    if (!dlg.on && ((work && (barY >= 0 || spinX >= 0)) || (mode == LAUNCH && splashBar >= 0))) {
        Graphics gr(back); gr.SetSmoothingMode(SmoothingModeAntiAlias); gr.SetPixelOffsetMode(PixelOffsetModeHalf); G = &gr; float bx = mode == LAUNCH ? WW / 2 - 60.f : X, by = mode == LAUNCH ? splashBar : barY, bw = mode == LAUNCH ? 120 : CW, bh = mode == LAUNCH ? 3 : 6;
        SolidBrush bg(GC(mode == LAUNCH ? NIGHT : P.bg)); auto wipe = [&](float x, float y, float w, float hh) { gr.SetSmoothingMode(SmoothingModeNone); gr.FillRectangle(&bg, floorf(x * S), floorf(y * S), ceilf(w * S) + 1, ceilf(hh * S) + 1); gr.SetSmoothingMode(SmoothingModeAntiAlias); };
        if (by >= 0) { wipe(bx - 1, by - 1, bw + 2, bh + 2); if (mode == LAUNCH) SplashBar(); else Bar(by, shown, barWait); }
        if (work && spinX >= 0) { wipe(spinX - 1, spinY - 1, 20, 20); Spinner(spinX, spinY); }
        gr.Flush(FlushIntentionSync); G = nullptr; if (by >= 0) show(bx - 1, by - 1, bw + 2, bh + 2); if (work && spinX >= 0) show(spinX - 1, spinY - 1, 20, 20);
    }
    ReleaseDC(g_wnd, h); double u = Now() - now; busy += u; worst = std::max(worst, u); frames++;
}
static void Redraw(bool l = true, bool r = true) { dirtyL |= l; dirtyR |= r; InvalidateRect(g_wnd, nullptr, FALSE); }
static void Go(Page p) { if (back && motion) { BitBlt(old, 0, 0, WW * S + 1, HH * S + 1, back, 0, 0, SRCCOPY); slide = GetTickCount64(); } page = p; scroll_ = scrollMax = 0; hover = down = 0; focus_ = 0; Redraw(); }

// ---------------------------------------------------------------- données
static string Resource(int id) { HRSRC r = FindResourceW(nullptr, MAKEINTRESOURCEW(id), (LPCWSTR)RT_RCDATA); if (!r) return ""; HGLOBAL h = LoadResource(nullptr, r); return string((const char *)LockResource(h), SizeofResource(nullptr, r)); }
static string Doc(const char *rel) { if (hasPayload) { string o; auto *e = g_zip.find(string("NoctysAI/") + rel); if (e && g_zip.read(*e, o)) return o; return ""; } wstring p = W(rel); for (auto &c : p) if (c == L'/') c = L'\\'; return ReadAll(C.source + L"\\" + p); }
static wstring CleanMd(string s) {
    if (s.compare(0, 3, "\xEF\xBB\xBF") == 0) s = s.substr(3); wstring w = W(s), o; Replace(w, L"\r\n", L"\n"); Replace(w, L"**", L""); Replace(w, L"`", L"");
    bool bol = true; for (size_t i = 0; i < w.size(); i++) { if (bol && w[i] == L'#') { while (i < w.size() && (w[i] == L'#' || w[i] == L' ')) i++; } if (bol && !w.compare(i, 2, L"- ")) { o += L"•  "; i += 2; } if (i >= w.size()) break; o += w[i]; bol = w[i] == L'\n'; } return Trim(o);
}
static void LoadModels() {
    static const int tv[] = {0, 2, 4, 6, 8, 10, 11, 12, 16, 20, 24, 32, 48, 80}, tr[] = {8, 16, 24, 32, 64, 96}; int v = 0, r = 8; for (int x : tv) if (pc.vram + .6 >= x) v = x; for (int x : tr) if (pc.ram + 1.2 >= x) r = x;
    string head = "V|" + std::to_string(v) + "|" + std::to_string(r); bool in = false; models.clear(); noctysList.clear();
    for (auto &l : Split(Resource(10), '\n')) { if (l.compare(0, 2, "V|") == 0) { in = Trim(l) == head; continue; } if (!in) continue; auto f = Split(Trim(l), '|');
        if (f[0] == "M" && f.size() >= 9) { Model m; m.name = W(f[1]); m.title = W(f[2]); m.variant = W(f[3]); m.size = atof(f[4].c_str()); m.fit = W(f[5]); m.unc = f[6] == "1"; m.best = f[7] == "1"; m.tight = f[8] == "1"; models.push_back(m); } else if (f[0] == "N" && f.size() > 1) noctysList = W(f[1]); }
    if (models.empty()) { Model m; m.name = L"huihui_ai/qwen3.5-abliterated:4B"; m.title = L"Qwen 3.5 4B"; m.size = 3.3; m.unc = m.best = true; models.push_back(m); }
    C.model = models[0]; for (auto &m : models) if (m.best) { C.model = m; break; }
}
static bool Payload() {
    HANDLE f = CreateFileW(SelfPath().c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr); LARGE_INTEGER z; if (f == INVALID_HANDLE_VALUE || !GetFileSizeEx(f, &z)) return false;
    HANDLE m = CreateFileMappingW(f, nullptr, PAGE_READONLY, 0, 0, nullptr); const u8 *d = m ? (const u8 *)MapViewOfFile(m, FILE_MAP_READ, 0, 0, 0) : nullptr; if (!d || z.QuadPart < 1000) return false; size_t n = (size_t)z.QuadPart; if (memcmp(d + n - 8, "NOCTYSZ1", 8)) return false;
    unsigned long long s = 0; for (int i = 7; i >= 0; i--) s = s << 8 | d[n - 16 + i]; return s && s <= n - 16 && g_zip.open(d + n - 16 - s, (size_t)s);
}
static void SetDir(wstring d) { while (d.size() > 3 && d.back() == L'\\') d.pop_back(); C.dir = d; bool inst = IsInstalled(d) && _wcsicmp(d.c_str(), C.source.c_str()); mode = inst ? UPDATE : INSTALL; if (inst) { verOld = W(Trim(ReadAll(d + L"\\VERSION"))); relOld = W(Trim(ReadAll(d + L"\\RELEASE"))); if (relOld.empty()) relOld = verOld; } }
static void PickDir() {
    IFileOpenDialog *f = nullptr; if (FAILED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_IFileOpenDialog, (void **)&f))) return; DWORD o; f->GetOptions(&o); f->SetOptions(o | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM); f->SetTitle(L"Où installer NoctysAI ?");
    IShellItem *i = nullptr; if (SUCCEEDED(f->Show(g_wnd)) && SUCCEEDED(f->GetResult(&i)) && i) { PWSTR p = nullptr; i->GetDisplayName(SIGDN_FILESYSPATH, &p); if (p) { wstring d = p; CoTaskMemFree(p); while (d.size() > 1 && d.back() == L'\\') d.pop_back(); if (!IsNoctys(d) && Lower(d.substr(d.find_last_of(L'\\') + 1)) != L"noctysai") d += L"\\NoctysAI"; SetDir(d); } i->Release(); } f->Release(); Redraw();
}
static void Begin(LPTHREAD_START_ROUTINE f) { g_cancel = false; { Lock k; g.phase = RUNNING; g.overall = 0; g.title = g.label = g.eta = g.error = L""; g.steps.clear(); } shown = cat.fill = mode == UNINSTALL ? 1 : 0; Go(WORK); CloseHandle(CreateThread(nullptr, 0, f, nullptr, 0, nullptr)); }
static void OpenApp() { wstring e = C.dir + L"\\NoctysAI.exe"; if (Exists(e)) CloseHandle(Spawn(L"\"" + e + L"\"", C.dir, nullptr, false)); else StartApp(C.dir, nullptr, nullptr); AllowSetForegroundWindow(ASFW_ANY); }
static void Ask(int act, const wstring &t, const wstring &x, const wstring &y, const wstring &n) { dlg.on = true; dlg.act = act; dlg.title = t; dlg.text = x; dlg.yes = y; dlg.no = n; focus_ = D_NO; Redraw(false); }

static void Click(int id) {
    switch (id) {
    case B_MIN: ShowWindow(g_wnd, SW_MINIMIZE); return;
    case B_CLOSE: case B_QUIT: SendMessageW(g_wnd, WM_CLOSE, 0, 0); return;
    case B_MODEL: Go(MODELS); return; case B_OPT: Go(OPTIONS); return; case B_READ: Go(READER); return; case B_BACK: Go(HOME); return; case B_DIR: PickDir(); return;
    case K_ADULT: adult = !adult; break; case K_LEGAL: legal = !legal; break;
    case B_LOG: { wstring l; { Lock k; l = g.log; } if (!Exists(l)) l = LogDir() + L"\\assistant.log"; ShellExecuteW(g_wnd, L"open", L"notepad.exe", (L"\"" + l + L"\"").c_str(), nullptr, SW_SHOW); return; }
    case B_STOP: Ask(1, L"Arrêter l'installation ?", L"Ce qui est déjà téléchargé est gardé. Tu pourras reprendre plus tard.", L"Arrêter", L"Continuer"); return;
    case D_NO: dlg.on = false; break;
    case D_YES: { int a = dlg.act; dlg.on = false; if (a == 3) { Begin(UninstallThread); return; } if (a == 9) break;      /* mise à jour ou désinstallation : on laisse finir */ g_cancel = true; if (g_job) TerminateJobObject(g_job, 1); g_job = CreateJobObjectW(nullptr, nullptr); if (a == 2) { DestroyWindow(g_wnd); return; } Say(L"Arrêt en cours"); break; }
    case B_MAIN:
        if (page == DONE) { OpenApp(); DestroyWindow(g_wnd); return; }
        if (mode == UNINSTALL) { if (!C.keep && page == HOME) Ask(3, L"Tout effacer ?", L"Tes conversations, ta mémoire et tes fichiers seront supprimés pour de bon.", L"Tout effacer", L"Annuler"); else Begin(UninstallThread); return; }
        if (mode == UPDATE) { Begin(UpdateThread); return; }
        { wstring t = Lower(TempDir()); if (Lower(C.dir).compare(0, t.size(), t) == 0) { MessageBoxW(g_wnd, L"Ce dossier est temporaire : Windows peut le vider. Choisis-en un autre.", L"NoctysAI", MB_ICONWARNING); return; } } Begin(InstallThread); return;
    default:
        if (id >= T_FIRST && id <= T_LAST) { doc = id - T_FIRST; scroll_ = 0; } else if (id >= M_FIRST && id < M_FIRST + (int)models.size()) C.model = models[id - M_FIRST]; else if (id == O_FIRST + 8) C.keep = !C.keep; else if (id >= O_FIRST && id < O_LAST) { auto o = Opts(); if ((size_t)(id - O_FIRST) < o.size()) *o[id - O_FIRST].v = !*o[id - O_FIRST].v; }
    }
    Redraw(false);
}
static int At(POINT p) { for (size_t i = hits.size(); i--;) if (hits[i].r.Contains((REAL)p.x, (REAL)p.y)) return hits[i].id; return 0; }

static LRESULT CALLBACK Proc(HWND w, UINT m, WPARAM a, LPARAM b) {
    if (taskMsg && m == taskMsg) { CoCreateInstance(CLSID_TaskbarList, nullptr, CLSCTX_INPROC_SERVER, IID_ITaskbarList3, (void **)&task); return 0; }
    switch (m) {
    case WM_NCCALCSIZE: if (a) return 0; break;
    case WM_NCACTIVATE: return DefWindowProcW(w, m, a, -1);
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: Paint(w); return 0;
    case WM_NCHITTEST: { POINT p = {GET_X_LPARAM(b), GET_Y_LPARAM(b)}; ScreenToClient(w, &p); if (At(p)) return HTCLIENT; if (p.y < 46 * S || p.x < LW * S || mode == LAUNCH) return HTCAPTION; return HTCLIENT; }
    case WM_NCMOUSEMOVE: if (hover) { hover = 0; Redraw(false); } break;
    case WM_MOUSEMOVE: { POINT p = {GET_X_LPARAM(b), GET_Y_LPARAM(b)}; if (dragBar) { scroll_ = std::max(0.f, std::min(scrollMax, (p.y / S - 150) / 320 * scrollMax)); Redraw(false); return 0; } int h = At(p); if (h != hover) { hover = h; Redraw(false); } TRACKMOUSEEVENT t = {sizeof t, TME_LEAVE, w, 0}; TrackMouseEvent(&t); return 0; }
    case WM_MOUSELEAVE: if (hover) { hover = 0; Redraw(false); } return 0;
    case WM_SETCURSOR: if (LOWORD(b) == HTCLIENT) { SetCursor(LoadCursorW(nullptr, hover && hover != B_MIN && hover != B_CLOSE ? IDC_HAND : IDC_ARROW)); return TRUE; } break;
    case WM_LBUTTONDOWN: { POINT p = {GET_X_LPARAM(b), GET_Y_LPARAM(b)}; kbd = false; SetCapture(w); if (scrollMax > 0 && p.x > (X + CW + 8) * S && p.y > 130 * S && p.y < 490 * S) { dragBar = true; SendMessageW(w, WM_MOUSEMOVE, a, b); return 0; } down = At(p); Redraw(false); return 0; }
    case WM_LBUTTONUP: { POINT p = {GET_X_LPARAM(b), GET_Y_LPARAM(b)}; ReleaseCapture(); bool d = dragBar; dragBar = false; int k = down; down = 0; if (!d && k && At(p) == k) Click(k); else Redraw(false); return 0; }
    case WM_MOUSEWHEEL: scroll_ = std::max(0.f, std::min(scrollMax, scroll_ - GET_WHEEL_DELTA_WPARAM(a) * .6f)); Redraw(false); return 0;
    case WM_KEYDOWN: {
        if (a == VK_TAB) { kbd = true; vector<int> o; for (auto &h : hits) if (h.id != B_MIN && h.id != B_CLOSE && h.r.Height > 4) o.push_back(h.id); if (!o.empty()) { int i = -1; for (size_t k = 0; k < o.size(); k++) if (o[k] == focus_) i = (int)k; int n = (int)o.size(); i = GetKeyState(VK_SHIFT) < 0 ? (i <= 0 ? n - 1 : i - 1) : (i + 1) % n; focus_ = o[i]; } Redraw(false); }
        else if (a == VK_RETURN || a == VK_SPACE) { int id = focus_; if (!id && a == VK_RETURN) for (auto &h : hits) if (h.id == B_MAIN || h.id == B_BACK) id = h.id; bool there = false; for (auto &h : hits) there |= h.id == id; if (id && there && !(b & (1 << 30))) Click(id); }
        else if (a == VK_ESCAPE) { if (dlg.on) Click(D_NO); else if (page == MODELS || page == OPTIONS || page == READER) Go(HOME); else SendMessageW(w, WM_CLOSE, 0, 0); }
        else if (a == VK_DOWN || a == VK_UP || a == VK_NEXT || a == VK_PRIOR) { if (page == MODELS && (a == VK_DOWN || a == VK_UP)) { int i = 0; for (size_t k = 0; k < models.size(); k++) if (models[k].name == C.model.name) i = (int)k; i = std::max(0, std::min((int)models.size() - 1, i + (a == VK_DOWN ? 1 : -1))); C.model = models[i]; scroll_ = std::max(0.f, i * 66.f - 140); } else scroll_ = std::max(0.f, std::min(scrollMax, scroll_ + (a == VK_DOWN ? 48 : a == VK_UP ? -48 : a == VK_NEXT ? 320 : -320))); Redraw(false); }
        return 0; }
    case WM_TIMER: if (Now() - lastFrame > .012) Frame(); return 0;      // seulement pendant qu'on déplace la fenêtre : la boucle principale est alors occupée
    case WM_ENTERSIZEMOVE: SetTimer(w, 1, 10, nullptr); return 0;
    case WM_EXITSIZEMOVE: KillTimer(w, 1); return 0;
    case WM_APP + 1: {
        Phase ph; double ov; { Lock k; ph = g.phase; ov = g.overall; }
        if (task) { task->SetProgressState(w, ph == RUNNING ? (mode == UNINSTALL ? TBPF_INDETERMINATE : TBPF_NORMAL) : ph == FAILED ? TBPF_ERROR : TBPF_NOPROGRESS); if (ph == RUNNING && mode != UNINSTALL) task->SetProgressValue(w, (ULONGLONG)(ov * 1000), 1000); }
        if (mode == LAUNCH) { if (ph == OK) { DestroyWindow(w); return 0; } Redraw(); return 0; }
        if (page == WORK) Redraw(false);
        if (page == WORK && ph != RUNNING && ph != IDLE) { dlg.on = false; Go(ph == OK ? DONE : FAIL); if (g_quiet && page == FAIL) { g_quiet = false; ShowWindow(w, SW_SHOWNOACTIVATE); } if (GetForegroundWindow() != w) { FLASHWINFO f = {sizeof f, w, FLASHW_ALL | FLASHW_TIMERNOFG, 4, 0}; FlashWindowEx(&f); } }
        return 0; }
    case WM_SETTINGCHANGE: Theme(); Redraw(); return 0;
    case WM_DPICHANGED: { S = LOWORD(a) / 96.f; RECT *r = (RECT *)b; SetWindowPos(w, nullptr, r->left, r->top, WW * S, HH * S, SWP_NOZORDER); if (back) { HDC h = GetDC(w); MakeBack(h); ReleaseDC(w, h); } slide = 0; Redraw(); return 0; }
    case WM_CLOSE:
        if (page == WORK) { if (mode == INSTALL) Ask(2, L"Quitter l'installation ?", L"Elle s'arrêtera. Ce qui est déjà téléchargé est gardé.", L"Quitter", L"Continuer"); else Ask(0, L"Encore quelques secondes", L"Fermer maintenant laisserait NoctysAI dans un état incomplet.", L"", L"D'accord"); dlg.act = mode == INSTALL ? 2 : 9; return 0; }
        DestroyWindow(w); return 0;
    case READY:      // 2 : le serveur répond, on ouvre l'interface. 1 : elle est affichée. 0 : WebView2 a échoué, fenêtre de secours
        if (a == 2) { if (!AppOpen(w)) PostMessageW(w, READY, 0, 0); } else if (a == 1) DestroyWindow(w); else { if (g_app) { SetWindowLongPtrW(g_app, GWLP_USERDATA, 0); DestroyWindow(g_app); g_app = nullptr; } if (g_helper) { TerminateProcess(g_helper, 0); g_helper = nullptr; } CloseHandle(CreateThread(nullptr, 0, OldLaunch, nullptr, 0, nullptr)); }
        return 0;
    case WM_DESTROY: if (!g_shown) PostQuitMessage(0); return 0;
    }
    return DefWindowProcW(w, m, a, b);
}

int WINAPI wWinMain(HINSTANCE hi, HINSTANCE, PWSTR, int) {
    int argc; LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc); wstring arg = argc > 1 ? Lower(argv[1]) : L""; if (arg == L"/essai") return 0;
    SetEnvironmentVariableW(L"PSModulePath", nullptr);      // hérité de PowerShell 7, il prive powershell.exe de ses propres commandes (Get-FileHash)
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED); InitializeCriticalSection(&g.cs); WSADATA ws; WSAStartup(MAKEWORD(2, 2), &ws); wstring self = SelfPath(), here = Parent(self);
    if (arg == L"/compagnon") { if (argc > 2) g_web = _wtoi(argv[2]); ULONG_PTR gx; GdiplusStartupInput gi; GdiplusStartup(&gx, &gi, nullptr); SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2); return DeskMain(hi, here); }
    if (arg == L"/reprise") { Sleep(2000); arg = L""; }
    if (arg == L"/discret") { g_quiet = true; arg = L""; }      // ouverture avec Windows
    if (arg == L"/identite") { for (auto &d : {Known(FOLDERID_Desktop), Env(L"USERPROFILE") + L"\\Desktop", Known(FOLDERID_Programs), Known(FOLDERID_Startup)}) StampLink(d + L"\\NoctysAI.lnk"); return 0; }
    hasPayload = Payload();
    if (arg == L"/desinstaller") {      // travaille depuis une copie temporaire : le dossier d'origine peut être supprimé en entier
        wstring root = Env(L"NOCTYS_DESINSTALLER"); if (root.empty()) { wstring t = LogDir() + L"\\Desinstaller-NoctysAI.exe"; if (!CopyFileW(self.c_str(), t.c_str(), FALSE)) return 1; SetEnvironmentVariableW(L"NOCTYS_DESINSTALLER", here.c_str()); SetCurrentDirectoryW(LogDir().c_str()); HANDLE p = Spawn(L"\"" + t + L"\" /desinstaller", LogDir()); if (p) CloseHandle(p); return p ? 0 : 1; }
        SetEnvironmentVariableW(L"NOCTYS_DESINSTALLER", nullptr); C.dir = root; mode = UNINSTALL; if (!IsNoctys(root)) { MessageBoxW(nullptr, L"NoctysAI est introuvable : elle a peut-être déjà été supprimée.", L"NoctysAI", MB_ICONINFORMATION); return 1; } relOld = W(Trim(ReadAll(root + L"\\RELEASE")));
    } else if (!hasPayload && arg != L"/installer" && IsInstalled(here)) {
        mode = LAUNCH; C.dir = here; HWND n = FindWindowW(L"NoctysApp", nullptr);
        for (int i = 0; n && i < 80; i++) { wchar_t t[40] = {}; GetWindowTextW(n, t, 40); if (!wcsstr(t, L"fermeture")) break; Sleep(100); n = FindWindowW(L"NoctysApp", nullptr); }      // elle se ferme : on attend qu'elle ait disparu pour rouvrir
        if (n) { if (!g_quiet) Front(n); return 0; } HWND h = AppWindow(false); if (h && g_quiet) return 0; if (h) { ShowWindow(h, SW_RESTORE); SetForegroundWindow(h); return 0; } WW = 420; HH = 320;
    } else if (!hasPayload && !IsNoctys(here)) { MessageBoxW(nullptr, L"Ce Setup est incomplet. Télécharge-le à nouveau sur github.com/imnoctys/NoctysAI.", L"NoctysAI", MB_ICONERROR); return 1; }
    if (mode != LAUNCH) g_quiet = false;
    const wchar_t *one = mode == LAUNCH ? L"NoctysAI.Lanceur" : L"NoctysAI.Setup"; HANDLE mx = CreateMutexW(nullptr, FALSE, one);
    for (int i = 0; GetLastError() == ERROR_ALREADY_EXISTS; i++) {
        HWND o = FindWindowW(L"NoctysSetup", nullptr); if (o) { ShowWindow(o, SW_RESTORE); SetForegroundWindow(o); return 0; }
        if (mode != LAUNCH || i > 200) return 0;      // rouverte aussitôt : la fenêtre d'avant a disparu, son processus se termine encore
        CloseHandle(mx); Sleep(100); mx = CreateMutexW(nullptr, FALSE, one);
    }
    DeleteFileW((LogDir() + L"\\assistant.log").c_str()); g_job = CreateJobObjectW(nullptr, nullptr);
    if (mode == INSTALL) {
        if (!hasPayload) { C.source = here; Unblock(here); } verNew = W(Trim(Doc("VERSION"))); relNew = W(Trim(Doc("RELEASE"))); Log(L"NoctysAI " + verNew + (hasPayload ? L" (Setup)" : L" (dossier)")); pc = Detect(); Log(pc.gpu + L", " + Num(pc.vram, 1) + L" Go, RAM " + Num(pc.ram, 1) + L" Go"); LoadModels();
        for (auto &l : Split(Resource(11), '\n')) if (!Trim(l).empty()) news.push_back(W(Trim(l)));
        const char *f[] = {"legal/CONDITIONS_UTILISATION.md", "legal/CONFIDENTIALITE.md", "legal/LICENCES_TIERS.md", "LICENSE", "legal/CREDITS.md"}; const wchar_t *t[] = {L"Conditions d'utilisation", L"Confidentialité", L"Licences des autres logiciels", L"Licence MIT", L"Crédits"}; for (int i = 0; i < 5; i++) docs.push_back({t[i], CleanMd(Doc(f[i]))});
        C.dev = !FindExe(L"git").empty() && !FindExe(L"node").empty(); C.docker = !FindExe(L"docker").empty() && pc.ram >= 11;      // Docker prend 2 Go de RAM : pas d'office sur un petit PC
        wstring e = FindExisting(); SetDir(C.source.empty() ? (e.empty() ? Env(L"LOCALAPPDATA") + L"\\Programs\\NoctysAI" : e) : !e.empty() && _wcsicmp(e.c_str(), here.c_str()) ? e : here);
        if (docs[0].second.empty() || verNew.empty()) { MessageBoxW(nullptr, L"Ce Setup est abîmé. Télécharge-le à nouveau.", L"NoctysAI", MB_ICONERROR); return 1; }
    }
    BOOL an = TRUE; SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, &an, 0); motion = an; Theme(); ULONG_PTR gt; GdiplusStartupInput gi; GdiplusStartup(&gt, &gi, nullptr);
    HRESULT (WINAPI *aumid)(PCWSTR) = (HRESULT (WINAPI *)(PCWSTR))(void *)GetProcAddress(GetModuleHandleW(L"shell32.dll"), "SetCurrentProcessExplicitAppUserModelID"); if (aumid) aumid(mode == LAUNCH ? L"NoctysAI.App" : L"NoctysAI.Setup");
    taskMsg = RegisterWindowMessageW(L"TaskbarButtonCreated");
    HDC sc = GetDC(nullptr); S = GetDeviceCaps(sc, LOGPIXELSX) / 96.f; ReleaseDC(nullptr, sc); POINT cur; GetCursorPos(&cur); HMONITOR mon = MonitorFromPoint(cur, MONITOR_DEFAULTTOPRIMARY); MONITORINFO mi = {sizeof mi}; GetMonitorInfoW(mon, &mi);
    HRESULT (WINAPI *gd)(HMONITOR, int, UINT *, UINT *) = nullptr; if (HMODULE sh = LoadLibraryW(L"shcore.dll")) gd = (HRESULT (WINAPI *)(HMONITOR, int, UINT *, UINT *))(void *)GetProcAddress(sh, "GetDpiForMonitor"); UINT dx, dy; if (gd && SUCCEEDED(gd(mon, 0, &dx, &dy))) S = dx / 96.f;
    wstring es = Env(L"NOCTYS_ECHELLE"); if (!es.empty()) S = (float)_wtof(es.c_str());
    WNDCLASSW wc = {}; wc.lpfnWndProc = Proc; wc.hInstance = hi; wc.lpszClassName = L"NoctysSetup"; wc.hIcon = LoadIconW(hi, MAKEINTRESOURCEW(1)); wc.hCursor = LoadCursorW(nullptr, IDC_ARROW); RegisterClassW(&wc); int pw = WW * S, ph = HH * S;
    g_wnd = CreateWindowExW(WS_EX_APPWINDOW, L"NoctysSetup", mode == LAUNCH ? L"Ouverture de NoctysAI" : mode == UNINSTALL ? L"Désinstallation de NoctysAI" : L"Installation de NoctysAI", WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX,
        (mi.rcWork.left + mi.rcWork.right - pw) / 2, (mi.rcWork.top + mi.rcWork.bottom - ph) / 2, pw, ph, nullptr, nullptr, hi, nullptr);
    int round = 2; DwmSetWindowAttribute(g_wnd, 33, &round, 4); COLORREF none = 0xFFFFFFFE; DwmSetWindowAttribute(g_wnd, 34, &none, 4); SetWindowPos(g_wnd, nullptr, 0, 0, pw, ph, SWP_NOMOVE | SWP_NOZORDER | SWP_FRAMECHANGED);
    if (mode == LAUNCH) CloseHandle(CreateThread(nullptr, 0, NativeLaunch, nullptr, 0, nullptr));
    if (!g_quiet) { ShowWindow(g_wnd, SW_SHOW); SetForegroundWindow(g_wnd); } lastFrame = Now();
    // Une image par rafraîchissement de l'écran (60, 144, 240 Hz) : DwmFlush attend la fin de la composition en cours.
    if (HMODULE mm = LoadLibraryW(L"winmm.dll")) if (auto f = (UINT (WINAPI *)(UINT))(void *)GetProcAddress(mm, "timeBeginPeriod")) f(1);
    DEVMODEW dm = {}; dm.dmSize = sizeof dm; int hz = EnumDisplaySettingsW(nullptr, ENUM_CURRENT_SETTINGS, &dm) ? (int)dm.dmDisplayFrequency : 60; double period = 1. / std::max(60, std::min(240, hz)), next = 0; bool timer = false; int late = 0;
    HANDLE wt = CreateWaitableTimerExW(nullptr, nullptr, 2, TIMER_ALL_ACCESS); if (!wt) wt = CreateWaitableTimerW(nullptr, FALSE, nullptr);      // 2 : haute précision (Windows 10 1803 et plus)
    MSG m; bool run = true; double t0 = Now(); while (run) {
        while (run && PeekMessageW(&m, nullptr, 0, 0, PM_REMOVE)) { if (m.message == WM_QUIT) run = false; else { TranslateMessage(&m); DispatchMessageW(&m); } } if (!run) break;
        if (!IsWindow(g_wnd)) { while (GetMessageW(&m, nullptr, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); } break; }      // l'écran d'ouverture a laissé la place à la fenêtre
        if (IsIconic(g_wnd) || g_quiet) { MsgWaitForMultipleObjects(0, nullptr, FALSE, 200, QS_ALLINPUT); Frame(); continue; }
        double start = Now(); Frame(); double used = Now() - start;
        if (used > .012 && frames > 20) { MsgWaitForMultipleObjects(0, nullptr, FALSE, 16, QS_ALLINPUT); continue; }      // PC lent : une image sur deux, le processeur reste à l'installation
        if (!timer) { bool ok = SUCCEEDED(DwmFlush()); double d = Now() - start; if (!ok || d < .003) timer = true; else if (d > period * 1.5) { if (++late > 12) timer = true; } else if (late) late--; }
        if (timer) {      // synchro absente ou en retard : minuteur précis, à la fréquence de l'écran
            next = std::max(next + period, Now() - period); double left = next - Now(); if (left < .0005) continue;
            if (wt) { LARGE_INTEGER due; due.QuadPart = -(LONGLONG)(left * 1e7); SetWaitableTimer(wt, &due, 0, nullptr, nullptr, FALSE); MsgWaitForMultipleObjects(1, &wt, FALSE, 50, QS_ALLINPUT); } else Sleep((DWORD)(left * 1000));
        }
    }
    double secs = Now() - t0; if (frames > 30) Log(L"Animation : " + Num(frames / secs, 0) + L" images/s, " + Num(busy / frames * 1000, 2) + L" ms de calcul par image (écran " + std::to_wstring(hz) + L" Hz, " + (timer ? L"minuteur" : L"synchro de Windows") + L"), pire " + Num(worst * 1000, 1) + L" ms");
    if (g_port && page == WORK && g_job) TerminateJobObject(g_job, 1); GdiplusShutdown(gt); return page == FAIL ? 1 : 0;
}
