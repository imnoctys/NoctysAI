// NoctysAI.exe : un seul programme pour installer, mettre à jour, désinstaller et ouvrir NoctysAI.
//   Setup-NoctysAI-<version>.exe  = ce programme + le zip de NoctysAI collé à la fin : [exe][zip][taille sur 8 octets]["NOCTYSZ1"]
//   NoctysAI.exe (dossier installé) ouvre l'application ; sans environnement Python, il propose l'installation
//   Options : /installer  /desinstaller  /identite (raccourcis)  /essai (vérifie seulement que Windows accepte de le lancer)
// Fenêtre dessinée avec GDI+ et GDI, sans dépendance. Compilé avec Zig : voir outils/fabriquer_setup.py.
#include "travail.h"
#include "chat.h"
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
static void Poly(GraphicsPath &p, const float *a, size_t n) { vector<PointF> v(n / 2); for (size_t i = 0; i < n / 2; i++) v[i] = PointF(a[i * 2], a[i * 2 + 1]); p.AddPolygon(v.data(), (INT)v.size()); }
#define POLY(p, a) Poly(p, a, sizeof a / sizeof *a)
static void DrawCat(float cx, float cy, float size) {
    // Dessiné en 2 ou 3 fois plus grand puis réduit : Windows ne lisse pas les découpes (vague, pupille).
    const int ss = S < 1.5f ? 3 : 2, bw = (int)((size + 40) * S), bh = (int)((size * .78f + 30) * S), ox = (int)((cx - size / 2 - 20) * S), oy = (int)((cy - size * .39f - 15) * S);
    static vector<DWORD> big, small_; big.assign((size_t)bw * ss * bh * ss, 0); small_.resize((size_t)bw * bh); Graphics *keep = G; keep->Flush(FlushIntentionSync);
    { Bitmap bmp(bw * ss, bh * ss, bw * ss * 4, PixelFormat32bppRGB, (BYTE *)big.data()); Graphics gg(&bmp); G = &gg;
    float k = size * S * ss / 440; GraphicsState st = G->Save(); G->SetSmoothingMode(SmoothingModeAntiAlias);
    G->TranslateTransform((bw / 2.f + cat.px * 5 * S) * ss, (bh / 2.f + cat.py * 4 * S) * ss); G->ScaleTransform(k, k); G->TranslateTransform(-256, -266);
    GraphicsPath head; POLY(head, CAT_HEAD); SolidBrush white(Color(255, 255, 255)), night(GC(NIGHT)), empty(Color(255, 46, 46, 52));
    if (cat.fill >= .999f) G->FillPath(&white, &head);
    else {
        G->FillPath(&empty, &head); GraphicsState s2 = G->Save(); float top = 424 - 318 * cat.fill; vector<PointF> v; for (int x = 20; x <= 490; x += 10) v.push_back(PointF((REAL)x, top + 5 * sinf(x * .035f + cat.wave) + 2.5f * sinf(x * .071f - cat.wave * 1.6f)));
        v.push_back(PointF(490, 440)); v.push_back(PointF(20, 440)); GraphicsPath w; w.AddPolygon(v.data(), (INT)v.size()); G->SetClip(&w, CombineModeIntersect); G->FillPath(&white, &head); G->Restore(s2);
    }
    GraphicsPath cross, nose; POLY(cross, CAT_CROSS); POLY(nose, CAT_NOSE); G->FillPath(&night, &cross); G->FillPath(&night, &nose);
    float lid = std::max(.07f, cat.lid); G->TranslateTransform(0, 322 * (1 - lid)); G->ScaleTransform(1, lid);
    GraphicsPath eye; POLY(eye, CAT_EYE); G->FillPath(&night, &eye);
    if (lid > .25f) { G->SetClip(&eye, CombineModeIntersect); G->TranslateTransform(cat.px * 20 - 2, cat.py * 5); GraphicsPath slit; POLY(slit, CAT_SLIT); SolidBrush b(cat.fill > .42f || page != WORK ? Color(255, 255, 255) : Color(255, 46, 46, 52)); G->FillPath(&b, &slit); }
    G->Restore(st); gg.Flush(FlushIntentionSync); }
    G = keep; const int n = ss * ss;
    for (int y = 0; y < bh; y++) for (int x = 0; x < bw; x++) { unsigned r = 0, v = 0, b = 0; for (int j = 0; j < ss; j++) { const DWORD *p = &big[(size_t)(y * ss + j) * bw * ss + x * ss]; for (int i = 0; i < ss; i++) { r += p[i] >> 16 & 255; v += p[i] >> 8 & 255; b += p[i] & 255; } } small_[(size_t)y * bw + x] = (r / n) << 16 | (v / n) << 8 | b / n; }
    BITMAPINFO bi = {}; bi.bmiHeader = {sizeof(BITMAPINFOHEADER), bw, -bh, 1, 32, BI_RGB}; SetDIBitsToDevice(D, ox, oy, bw, bh, 0, 0, 0, bh, small_.data(), &bi, DIB_RGB_COLORS);
}
static bool CatStep() {      // vrai si le dessin a changé
    POINT m; RECT r; GetCursorPos(&m); GetWindowRect(g_wnd, &r); float cx = r.left + (mode == LAUNCH ? WW / 2.f : LW / 2.f) * S, cy = r.top + 250 * S, dx = (m.x - cx) / (420 * S), dy = (m.y - cy) / (360 * S);
    float l = sqrtf(dx * dx + dy * dy); if (l > 1) { dx /= l; dy /= l; } Cat o = cat; if (motion) { cat.px += (dx - cat.px) * .16f; cat.py += (dy - cat.py) * .16f; }
    ULONGLONG t = GetTickCount64(); if (!cat.blink) cat.blink = t + 1800; float open = mode == UNINSTALL ? .5f : page == FAIL ? .4f : 1; 
    if (motion && t > cat.blink) { float q = (t - cat.blink) / 170.f; if (q >= 1) cat.blink = t + 2600 + (t * 7919) % 3800; else open *= fabsf(1 - 2 * q); cat.lid = open; } else cat.lid += (open - cat.lid) * .3f;
    Phase ph; double ov; { Lock k; ph = g.phase; ov = g.overall; } bool work = page == WORK && mode != UNINSTALL; float target = work ? (float)ov : page == FAIL && mode != UNINSTALL ? shown : 1;
    if (work) { shown += (target - shown) * .09f; if (fabsf(target - shown) < .0008f) shown = target; cat.fill = shown; if (motion) cat.wave += .075f; } else cat.fill += (target - cat.fill) * .12f;
    if (cat.fill > .9985f && !work) cat.fill = 1; (void)ph;
    return fabsf(o.px - cat.px) + fabsf(o.py - cat.py) > .002f || fabsf(o.lid - cat.lid) > .004f || o.fill != cat.fill || (work && motion);
}
static void DrawLeft() {
    SolidBrush b(GC(NIGHT)); G->FillRectangle(&b, 0.f, 0.f, (REAL)LW * S, (REAL)HH * S); DrawCat(LW / 2.f, 252, 272);
    Text(L"NoctysAI", 32, HH - 74.f, 200, 17, 600, RGB(255, 255, 255), DT_SINGLELINE); Text(L"Version " + (mode == UNINSTALL ? relOld : relNew) + L". Créé avec Claude, prompté par imnoctys.", 32, HH - 48.f, 300, 12, 400, RGB(150, 150, 160), DT_SINGLELINE);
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
    Box(X, y, CW, 6, 3, P.line); if (indet) { float t = fmodf(GetTickCount64() / 1500.f, 1.f), a = std::max(0.f, t * 1.4f - .4f), b = std::min(1.f, t * 1.4f); if (b > a + .015f) Box(X + CW * a, y, CW * (b - a), 6, 3, P.acc); } else if (v > .012f) Box(X, y, CW * v, 6, 3, P.acc);
}
static void PageWork() {
    vector<Step> st; wstring t, l, e; bool ind; { Lock k; st = g.steps; t = g.title; l = g.label; e = g.eta; ind = g.indet; }
    if (mode == UNINSTALL) { Head(L"Désinstallation", l); Bar(170, 0, true); return; }
    Text(std::to_wstring((int)(shown * 100 + .5f)) + L" %", X - 3, 44, 300, 60, 300, P.ink, DT_SINGLELINE); Text(e, X + 200, 90, CW - 200, 14, 400, P.dim, DT_RIGHT | DT_SINGLELINE);
    Bar(138, shown, false); Text(t.empty() ? L"Préparation" : t, X, 160, CW, 17, 600, P.ink, DT_SINGLELINE | DT_END_ELLIPSIS); Text(l, X, 186, CW, 14, 400, P.dim, DT_SINGLELINE | DT_END_ELLIPSIS); (void)ind;
    int cur = 0; for (int i = 0; i < (int)st.size(); i++) if (st[i].status != L"pending") cur = i; int a = std::max(0, std::min(cur - 3, (int)st.size() - 7)); float y = 230; HLine(X, 216, CW);
    for (int i = a; i < (int)st.size() && i < a + 7; i++, y += 33) {
        auto &s = st[i]; bool run = s.status == L"run", pend = s.status == L"pending", bad = s.status == L"fail" || s.status == L"warn"; 
        if (run) { float q = fmodf(GetTickCount64() / 900.f, 1.f) * 360; Pen p(GC(P.acc), 2 * S); p.SetStartCap(LineCapRound); p.SetEndCap(LineCapRound); G->DrawArc(&p, (X + 2) * S, (y + 3) * S, 14 * S, 14 * S, q, 250); } else if (pend) Box(X + 6, y + 7, 6, 6, 3, P.line); else if (bad) Text(L"!", X, y - 1, 18, 15, 700, P.bad, DT_CENTER | DT_SINGLELINE); else Tick(X, y, 18, P.acc);
        float w = Width(s.title, 14, run ? 600 : 400); Text(s.title, X + 30, y, CW - 30, 14, run ? 600 : 400, pend ? P.dim : P.ink, DT_SINGLELINE); if (!pend && !run) Text(s.detail, X + 42 + w, y + 1, CW - 42 - w, 13, 400, P.dim, DT_SINGLELINE | DT_END_ELLIPSIS | DT_RIGHT);
    }
    static const wchar_t *tips[] = {L"Ctrl+Alt+N fait apparaître NoctysAI, où que tu sois.", L"Ctrl+K cherche dans toutes tes conversations.", L"Tes conversations restent sur ton ordinateur.", L"Échap arrête tout de suite ce que l'IA fait sur ton PC.", L"Réglages, Téléphone : parle à ton IA depuis ton canapé.", L"Tu peux réduire cette fenêtre, l'installation continue."};
    if (mode == INSTALL) Text(tips[GetTickCount64() / 9000 % 6], X, 516, CW - 80, 13, 400, P.dim, DT_SINGLELINE | DT_END_ELLIPSIS);
    if (mode == INSTALL) Link(B_STOP, X + CW - Width(L"Arrêter", 14, 600), 515, L"Arrêter");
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
static void DrawSplash() {
    SolidBrush b(GC(NIGHT)); G->FillRectangle(&b, 0.f, 0.f, WW * S + 1, HH * S + 1); wstring l, e; Phase ph; { Lock k; l = g.label; e = g.error; ph = g.phase; } DrawCat(WW / 2.f, ph == FAILED ? 92.f : 134.f, ph == FAILED ? 130.f : 196.f);
    if (ph == FAILED) { Text(e, 40, 168, WW - 80.f, 14, 400, RGB(235, 235, 240), DT_CENTER | DT_WORDBREAK); Pal sv = P; P.soft = RGB(38, 38, 44); P.ink = RGB(255, 255, 255); P.btn = RGB(255, 255, 255); P.btnInk = 0; Button(B_LOG, 40, HH - 66.f, 164, 40, L"Ouvrir le journal", false); Button(B_QUIT, 216, HH - 66.f, 164, 40, L"Fermer"); P = sv; return; }
    Text(l, 0, HH - 58.f, (float)WW, 14, 400, RGB(170, 170, 180), DT_CENTER | DT_SINGLELINE); float t = fmodf(GetTickCount64() / 1300.f, 1.f), a = std::max(0.f, t * 1.5f - .5f), z = std::min(1.f, t * 1.5f); Box(WW / 2 - 60.f, HH - 26.f, 120, 3, 1.5f, RGB(46, 46, 52)); if (z > a + .03f) Box(WW / 2 - 60 + 120 * a, HH - 26.f, 120 * (z - a), 3, 1.5f, RGB(255, 255, 255));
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
    case WM_TIMER: {
        if (IsIconic(w)) { Lock k; shown = (float)g.overall; return 0; } bool c = CatStep(); bool anim = page == WORK || mode == LAUNCH; if (c || anim || slide) Redraw(c, anim); 
        return 0; }
    case WM_APP + 1: {
        Phase ph; double ov; { Lock k; ph = g.phase; ov = g.overall; }
        if (task) { task->SetProgressState(w, ph == RUNNING ? (mode == UNINSTALL ? TBPF_INDETERMINATE : TBPF_NORMAL) : ph == FAILED ? TBPF_ERROR : TBPF_NOPROGRESS); if (ph == RUNNING && mode != UNINSTALL) task->SetProgressValue(w, (ULONGLONG)(ov * 1000), 1000); }
        if (mode == LAUNCH) { if (ph == OK) { DestroyWindow(w); return 0; } Redraw(); return 0; }
        if (page == WORK && ph != RUNNING && ph != IDLE) { dlg.on = false; Go(ph == OK ? DONE : FAIL); if (GetForegroundWindow() != w) { FLASHWINFO f = {sizeof f, w, FLASHW_ALL | FLASHW_TIMERNOFG, 4, 0}; FlashWindowEx(&f); } }
        return 0; }
    case WM_SETTINGCHANGE: Theme(); Redraw(); return 0;
    case WM_DPICHANGED: { S = LOWORD(a) / 96.f; RECT *r = (RECT *)b; SetWindowPos(w, nullptr, r->left, r->top, WW * S, HH * S, SWP_NOZORDER); if (back) { HDC h = GetDC(w); MakeBack(h); ReleaseDC(w, h); } slide = 0; Redraw(); return 0; }
    case WM_CLOSE:
        if (page == WORK) { if (mode == INSTALL) Ask(2, L"Quitter l'installation ?", L"Elle s'arrêtera. Ce qui est déjà téléchargé est gardé.", L"Quitter", L"Continuer"); else Ask(0, L"Encore quelques secondes", L"Fermer maintenant laisserait NoctysAI dans un état incomplet.", L"", L"D'accord"); dlg.act = mode == INSTALL ? 2 : 9; return 0; }
        DestroyWindow(w); return 0;
    case WM_DESTROY: PostQuitMessage(0); return 0;
    }
    return DefWindowProcW(w, m, a, b);
}

int WINAPI wWinMain(HINSTANCE hi, HINSTANCE, PWSTR, int) {
    int argc; LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc); wstring arg = argc > 1 ? Lower(argv[1]) : L""; if (arg == L"/essai") return 0;
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED); InitializeCriticalSection(&g.cs); WSADATA ws; WSAStartup(MAKEWORD(2, 2), &ws); wstring self = SelfPath(), here = Parent(self);
    if (arg == L"/identite") { for (auto &d : {Known(FOLDERID_Desktop), Env(L"USERPROFILE") + L"\\Desktop", Known(FOLDERID_Programs), Known(FOLDERID_Startup)}) StampLink(d + L"\\NoctysAI.lnk"); return 0; }
    hasPayload = Payload();
    if (arg == L"/desinstaller") {      // travaille depuis une copie temporaire : le dossier d'origine peut être supprimé en entier
        wstring root = Env(L"NOCTYS_DESINSTALLER"); if (root.empty()) { wstring t = LogDir() + L"\\Desinstaller-NoctysAI.exe"; if (!CopyFileW(self.c_str(), t.c_str(), FALSE)) return 1; SetEnvironmentVariableW(L"NOCTYS_DESINSTALLER", here.c_str()); SetCurrentDirectoryW(LogDir().c_str()); HANDLE p = Spawn(L"\"" + t + L"\" /desinstaller", LogDir()); if (p) CloseHandle(p); return p ? 0 : 1; }
        SetEnvironmentVariableW(L"NOCTYS_DESINSTALLER", nullptr); C.dir = root; mode = UNINSTALL; if (!IsNoctys(root)) { MessageBoxW(nullptr, L"NoctysAI est introuvable : elle a peut-être déjà été supprimée.", L"NoctysAI", MB_ICONINFORMATION); return 1; } relOld = W(Trim(ReadAll(root + L"\\RELEASE")));
    } else if (!hasPayload && arg != L"/installer" && IsInstalled(here)) {
        mode = LAUNCH; C.dir = here; HWND h = AppWindow(false); if (h) { ShowWindow(h, SW_RESTORE); SetForegroundWindow(h); return 0; } WW = 420; HH = 320;
    } else if (!hasPayload && !IsNoctys(here)) { MessageBoxW(nullptr, L"Ce Setup est incomplet. Télécharge-le à nouveau sur github.com/imnoctys/NoctysAI.", L"NoctysAI", MB_ICONERROR); return 1; }
    CreateMutexW(nullptr, FALSE, mode == LAUNCH ? L"NoctysAI.Lanceur" : L"NoctysAI.Setup"); if (GetLastError() == ERROR_ALREADY_EXISTS) { HWND o = FindWindowW(L"NoctysSetup", nullptr); if (o) { ShowWindow(o, SW_RESTORE); SetForegroundWindow(o); } return 0; }
    DeleteFileW((LogDir() + L"\\assistant.log").c_str()); g_job = CreateJobObjectW(nullptr, nullptr);
    if (mode == INSTALL) {
        if (!hasPayload) { C.source = here; Unblock(here); } verNew = W(Trim(Doc("VERSION"))); relNew = W(Trim(Doc("RELEASE"))); Log(L"NoctysAI " + verNew + (hasPayload ? L" (Setup)" : L" (dossier)")); pc = Detect(); Log(pc.gpu + L", " + Num(pc.vram, 1) + L" Go, RAM " + Num(pc.ram, 1) + L" Go"); LoadModels();
        for (auto &l : Split(Resource(11), '\n')) if (!Trim(l).empty()) news.push_back(W(Trim(l)));
        const char *f[] = {"legal/CONDITIONS_UTILISATION.md", "legal/CONFIDENTIALITE.md", "legal/LICENCES_TIERS.md", "LICENSE", "legal/CREDITS.md"}; const wchar_t *t[] = {L"Conditions d'utilisation", L"Confidentialité", L"Licences des autres logiciels", L"Licence MIT", L"Crédits"}; for (int i = 0; i < 5; i++) docs.push_back({t[i], CleanMd(Doc(f[i]))});
        C.dev = !FindExe(L"git").empty() && !FindExe(L"node").empty(); C.docker = !FindExe(L"docker").empty();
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
    if (mode == LAUNCH) CloseHandle(CreateThread(nullptr, 0, LaunchThread, nullptr, 0, nullptr));
    ShowWindow(g_wnd, SW_SHOW); SetForegroundWindow(g_wnd); SetTimer(g_wnd, 1, 25, nullptr);
    MSG m; while (GetMessageW(&m, nullptr, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); }
    if (g_port && page == WORK && g_job) TerminateJobObject(g_job, 1); GdiplusShutdown(gt); return page == FAIL ? 1 : 0;
}
