// NoctysAI.exe : outils communs (texte, fichiers, zip, JSON, HTTP local, programmes, détection de la machine).
#pragma once
#define NOMINMAX
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <windowsx.h>
#include <objbase.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <shellapi.h>
#include <propsys.h>
#include <dwmapi.h>
#include <dxgi.h>
#include <winhttp.h>
#include <tlhelp32.h>
#include <algorithm>
#include <cmath>
#include <functional>
#include <map>
#include <string>
#include <vector>
namespace Gdiplus { using std::max; using std::min; }
#include <gdiplus.h>

using std::string; using std::vector; using std::wstring;
typedef unsigned char u8;

// ---------------------------------------------------------------- texte
inline wstring W(const string &s, UINT cp = CP_UTF8) {
    if (s.empty()) return L"";
    int n = MultiByteToWideChar(cp, 0, s.data(), (int)s.size(), nullptr, 0);
    wstring o(n, 0); MultiByteToWideChar(cp, 0, s.data(), (int)s.size(), &o[0], n); return o;
}
inline string U(const wstring &s) {
    if (s.empty()) return "";
    int n = WideCharToMultiByte(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0, nullptr, nullptr);
    string o(n, 0); WideCharToMultiByte(CP_UTF8, 0, s.data(), (int)s.size(), &o[0], n, nullptr, nullptr); return o;
}
template <class T> T Trim(T s) {
    size_t a = 0, b = s.size();
    while (a < b && (s[a] == ' ' || s[a] == '\r' || s[a] == '\n' || s[a] == '\t')) a++;
    while (b > a && (s[b - 1] == ' ' || s[b - 1] == '\r' || s[b - 1] == '\n' || s[b - 1] == '\t')) b--;
    return s.substr(a, b - a);
}
inline vector<string> Split(const string &s, char c) {
    vector<string> o; size_t p = 0, q;
    while ((q = s.find(c, p)) != string::npos) { o.push_back(s.substr(p, q - p)); p = q + 1; }
    o.push_back(s.substr(p)); return o;
}
inline void Replace(wstring &s, const wstring &a, const wstring &b) { for (size_t p = 0; (p = s.find(a, p)) != wstring::npos; p += b.size()) s.replace(p, a.size(), b); }
inline wstring Lower(wstring s) { if (!s.empty()) CharLowerBuffW(&s[0], (DWORD)s.size()); return s; }
inline wstring Num(double v, int dec) {      // « 6,6 »
    wchar_t b[64]; _snwprintf(b, 64, L"%.*f", dec, v); wstring s = b; for (auto &c : s) if (c == L'.') c = L','; return s;
}
// Temps restant, volontairement arrondi : un chiffre à la seconde près serait faux et saute sans arrêt.
inline wstring Left(double s) {
    if (s < 0) return L""; if (s < 12) return L"Bientôt fini"; if (s < 85) return L"Encore " + std::to_wstring((int)(s / 10 + 1) * 10) + L" s environ";
    int m = (int)ceil(s / 60); if (m < 60) return L"Encore " + std::to_wstring(m) + L" min environ"; m = (m + 4) / 5 * 5; return L"Encore " + std::to_wstring(m / 60) + L" h" + (m % 60 ? L" " + std::to_wstring(m % 60) : L"") + L" environ";
}
inline wstring Duration(double s) {
    if (!(s > 0)) return L"";
    long t = (long)s; wchar_t b[64];
    if (t >= 3600) _snwprintf(b, 64, L"%ld h %02ld min", t / 3600, t % 3600 / 60);
    else if (t >= 60) _snwprintf(b, 64, L"%ld min %02ld s", t / 60, t % 60);
    else _snwprintf(b, 64, L"%ld s", t);
    return b;
}

// ---------------------------------------------------------------- fichiers
inline bool Exists(const wstring &p) { return GetFileAttributesW(p.c_str()) != INVALID_FILE_ATTRIBUTES; }
inline bool IsDir(const wstring &p) { DWORD a = GetFileAttributesW(p.c_str()); return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY); }
inline wstring Env(const wchar_t *n) { wchar_t b[4096]; DWORD k = GetEnvironmentVariableW(n, b, 4096); return k && k < 4096 ? wstring(b, k) : L""; }
inline wstring Known(REFKNOWNFOLDERID id) { PWSTR p = nullptr; wstring s; if (SUCCEEDED(SHGetKnownFolderPath(id, 0, nullptr, &p)) && p) s = p; if (p) CoTaskMemFree(p); return s; }
inline wstring Parent(const wstring &p) { size_t k = p.find_last_of(L"\\/"); return k == wstring::npos ? L"" : p.substr(0, k); }
inline bool MakeDirs(const wstring &p) {
    if (p.empty() || IsDir(p)) return true;
    wstring up = Parent(p); if (up.size() > 2) MakeDirs(up);
    return CreateDirectoryW(p.c_str(), nullptr) || IsDir(p);
}
inline string ReadAll(const wstring &p) {
    HANDLE f = CreateFileW(p.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, 0, nullptr);
    if (f == INVALID_HANDLE_VALUE) return "";
    string o; char b[65536]; DWORD n; while (ReadFile(f, b, sizeof b, &n, nullptr) && n) o.append(b, n);
    CloseHandle(f); return o;
}
inline bool WriteAll(const wstring &p, const void *d, size_t n) {
    for (int i = 0; i < 4; i++) {
        HANDLE f = CreateFileW(p.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (f != INVALID_HANDLE_VALUE) { DWORD w = 0; BOOL ok = n ? WriteFile(f, d, (DWORD)n, &w, nullptr) : TRUE; CloseHandle(f); return ok && w == n; }
        if (GetLastError() == ERROR_ACCESS_DENIED) SetFileAttributesW(p.c_str(), FILE_ATTRIBUTE_NORMAL);
        Sleep(200);                                   // fichier tenu un instant par l'antivirus
    }
    return false;
}
inline void RemoveTree(const wstring &d) {
    WIN32_FIND_DATAW f; HANDLE h = FindFirstFileW((d + L"\\*").c_str(), &f);
    if (h != INVALID_HANDLE_VALUE) {
        do { wstring n = f.cFileName; if (n == L"." || n == L"..") continue; wstring p = d + L"\\" + n;
             if (f.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) { if (f.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) RemoveDirectoryW(p.c_str()); else DeleteFileW(p.c_str()); }
             else if (f.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) RemoveTree(p); else DeleteFileW(p.c_str());
        } while (FindNextFileW(h, &f));
        FindClose(h);
    }
    RemoveDirectoryW(d.c_str());
}
inline double FreeGB(wstring p) {
    while (p.size() > 3 && !IsDir(p)) p = Parent(p);
    if (p.size() == 2) p += L"\\";
    ULARGE_INTEGER a; return GetDiskFreeSpaceExW(p.c_str(), &a, nullptr, nullptr) ? a.QuadPart / 1e9 : -1;
}
inline wstring SelfPath() { wchar_t b[4096]; GetModuleFileNameW(nullptr, b, 4096); return b; }
inline wstring TempDir() { wchar_t b[MAX_PATH + 2]; GetTempPathW(MAX_PATH, b); wstring s = b; if (s.size() > 3 && s.back() == L'\\') s.pop_back(); wchar_t l[4096]; if (GetLongPathNameW(s.c_str(), l, 4096)) s = l; return s; }
inline wstring LogDir() { static wstring d; if (d.empty()) { d = TempDir() + L"\\NoctysAI-assistant"; MakeDirs(d); } return d; }
inline void Log(const wstring &m) {
    SYSTEMTIME t; GetLocalTime(&t); wchar_t b[40]; _snwprintf(b, 40, L"[%02d:%02d:%02d] ", t.wHour, t.wMinute, t.wSecond);
    string s = U(b + m + L"\r\n");
    HANDLE f = CreateFileW((LogDir() + L"\\assistant.log").c_str(), FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_ALWAYS, 0, nullptr);
    if (f != INVALID_HANDLE_VALUE) { DWORD w; WriteFile(f, s.data(), (DWORD)s.size(), &w, nullptr); CloseHandle(f); }
}

// ---------------------------------------------------------------- zip (décompression « deflate » intégrée : aucun outil externe)
struct Inflate {
    const u8 *in; size_t n, p = 0; u8 *out; size_t cap, o = 0; unsigned buf = 0; int cnt = 0; bool bad = false;
    int bits(int k) { while (cnt < k) { if (p >= n) { bad = true; return 0; } buf |= (unsigned)in[p++] << cnt; cnt += 8; } int v = buf & ((1u << k) - 1); buf >>= k; cnt -= k; return v; }
    struct Huff { short count[16], sym[288]; };
    static void build(Huff &h, const u8 *len, int n) {
        short off[16]; memset(h.count, 0, sizeof h.count);
        for (int i = 0; i < n; i++) h.count[len[i]]++;
        h.count[0] = 0; off[1] = 0; for (int i = 1; i < 15; i++) off[i + 1] = off[i] + h.count[i];
        for (int i = 0; i < n; i++) if (len[i]) h.sym[off[len[i]]++] = (short)i;
    }
    int decode(const Huff &h) {
        int code = 0, first = 0, idx = 0;
        for (int l = 1; l < 16; l++) { code |= bits(1); if (bad) return -1; int c = h.count[l]; if (code - c < first) return h.sym[idx + code - first]; idx += c; first = (first + c) << 1; code <<= 1; }
        bad = true; return -1;
    }
    bool run() {
        static const short lb[29] = {3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258}, le[29] = {0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0},
            db[30] = {1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577}, de[30] = {0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13};
        for (int last = 0; !last && !bad;) {
            last = bits(1); int type = bits(2);
            if (type == 0) {
                buf = 0; cnt = 0; if (p + 4 > n) return false;
                size_t len = in[p] | in[p + 1] << 8; p += 4; if (p + len > n || o + len > cap) return false;
                memcpy(out + o, in + p, len); p += len; o += len; continue;
            }
            if (type == 3) return false;
            Huff L, D; u8 len[320];
            if (type == 1) { int i = 0; for (; i < 144; i++) len[i] = 8; for (; i < 256; i++) len[i] = 9; for (; i < 280; i++) len[i] = 7; for (; i < 288; i++) len[i] = 8; build(L, len, 288); for (i = 0; i < 30; i++) len[i] = 5; build(D, len, 30); }
            else {
                static const u8 ord[19] = {16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15};
                int nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, i = 0; if (nl > 286 || nd > 30) return false;
                memset(len, 0, sizeof len); for (; i < nc; i++) len[ord[i]] = (u8)bits(3);
                build(L, len, 19); u8 ll[320]; i = 0;
                while (i < nl + nd) {
                    int s = decode(L); if (bad) return false;
                    if (s < 16) ll[i++] = (u8)s;
                    else { int v = 0, r; if (s == 16) { if (!i) return false; v = ll[i - 1]; r = 3 + bits(2); } else r = s == 17 ? 3 + bits(3) : 11 + bits(7); if (i + r > nl + nd) return false; while (r--) ll[i++] = (u8)v; }
                }
                build(L, ll, nl); build(D, ll + nl, nd);
            }
            for (;;) {
                int s = decode(L); if (bad) return false;
                if (s < 256) { if (o >= cap) return false; out[o++] = (u8)s; }
                else if (s == 256) break;
                else { s -= 257; if (s >= 29) return false; int l = lb[s] + bits(le[s]); s = decode(D); if (bad || s >= 30) return false; size_t d = db[s] + bits(de[s]); if (d > o || o + l > cap) return false; while (l--) { out[o] = out[o - d]; o++; } }
            }
        }
        return !bad;
    }
};
inline unsigned Crc(const u8 *d, size_t n) {
    static unsigned t[256]; if (!t[1]) for (unsigned i = 0; i < 256; i++) { unsigned c = i; for (int k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320u ^ (c >> 1) : c >> 1; t[i] = c; }
    unsigned c = ~0u; while (n--) c = t[(c ^ *d++) & 255] ^ (c >> 8); return ~c;
}
struct Zip {
    struct Ent { string name; int method; size_t csize, usize, off; unsigned crc; };
    const u8 *d = nullptr; size_t n = 0; vector<Ent> ents; string hold;
    static unsigned r2(const u8 *p) { return p[0] | p[1] << 8; }
    static unsigned r4(const u8 *p) { return p[0] | p[1] << 8 | p[2] << 16 | (unsigned)p[3] << 24; }
    bool open(const u8 *data, size_t size) {
        d = data; n = size; ents.clear(); if (n < 22) return false;
        size_t e = n - 22; while (r4(d + e) != 0x06054b50) { if (!e || n - e > 66000) return false; e--; }
        size_t k = r2(d + e + 10), p = r4(d + e + 16);
        for (size_t i = 0; i < k; i++) {
            if (p + 46 > n || r4(d + p) != 0x02014b50) return false;
            Ent x; x.method = r2(d + p + 10); x.crc = r4(d + p + 16); x.csize = r4(d + p + 20); x.usize = r4(d + p + 24); x.off = r4(d + p + 42);
            size_t nl = r2(d + p + 28); if (p + 46 + nl > n) return false; x.name.assign((const char *)d + p + 46, nl);
            ents.push_back(x); p += 46 + nl + r2(d + p + 30) + r2(d + p + 32);
        }
        return !ents.empty();
    }
    bool read(const Ent &e, string &out) const {
        if (e.off + 30 > n || r4(d + e.off) != 0x04034b50) return false;
        size_t s = e.off + 30 + r2(d + e.off + 26) + r2(d + e.off + 28); if (s + e.csize > n || e.usize > 1u << 30) return false;
        out.assign(e.usize, 0);
        if (e.method == 0) { if (e.csize != e.usize) return false; memcpy(&out[0], d + s, e.usize); }
        else if (e.method == 8) { Inflate i; i.in = d + s; i.n = e.csize; i.out = (u8 *)&out[0]; i.cap = e.usize; if (!i.run() || i.o != e.usize) return false; }
        else return false;
        return Crc((const u8 *)out.data(), out.size()) == e.crc;
    }
    const Ent *find(const string &name) const { for (auto &e : ents) if (e.name == name) return &e; return nullptr; }
};

// ---------------------------------------------------------------- JSON (lecture)
struct J {
    enum T { Nul, Bool, Numb, Str, Arr, Obj } t = Nul; double n = 0; string s; vector<J> a; vector<std::pair<string, J>> o;
    const J &operator[](const char *k) const { static J z; for (auto &x : o) if (x.first == k) return x.second; return z; }
    wstring w() const { return W(s); }
    static J parse(const string &x) { size_t p = 0; return val(x, p, 0); }
private:
    static void ws(const string &x, size_t &p) { while (p < x.size() && strchr(" \t\r\n", x[p])) p++; }
    static string str(const string &x, size_t &p) {
        string r; p++;
        while (p < x.size() && x[p] != '"') {
            if (x[p] != '\\') { r += x[p++]; continue; }
            if (++p >= x.size()) break; char c = x[p++];
            if (c == 'n') r += '\n'; else if (c == 't') r += '\t'; else if (c == 'r') r += '\r'; else if (c == 'b' || c == 'f') r += ' ';
            else if (c == 'u' && p + 4 <= x.size()) { wstring u(1, (wchar_t)strtoul(x.substr(p, 4).c_str(), nullptr, 16)); p += 4;
                if (u[0] >= 0xD800 && u[0] < 0xDC00 && p + 6 <= x.size() && x[p] == '\\') { u += (wchar_t)strtoul(x.substr(p + 2, 4).c_str(), nullptr, 16); p += 6; } r += U(u); }
            else r += c;
        }
        p++; return r;
    }
    static J val(const string &x, size_t &p, int depth) {
        J v; ws(x, p); if (p >= x.size() || depth > 40) return v; char c = x[p];
        if (c == '{') { v.t = Obj; p++; for (;;) { ws(x, p); if (p >= x.size() || x[p] == '}') { p++; break; } if (x[p] == ',') { p++; continue; } if (x[p] != '"') break; string k = str(x, p); ws(x, p); if (p < x.size() && x[p] == ':') p++; v.o.push_back({k, val(x, p, depth + 1)}); } }
        else if (c == '[') { v.t = Arr; p++; for (;;) { ws(x, p); if (p >= x.size() || x[p] == ']') { p++; break; } if (x[p] == ',') { p++; continue; } size_t q = p; v.a.push_back(val(x, p, depth + 1)); if (p == q) break; } }
        else if (c == '"') { v.t = Str; v.s = str(x, p); }
        else if (!x.compare(p, 4, "true")) { v.t = Bool; v.n = 1; p += 4; } else if (!x.compare(p, 5, "false")) { v.t = Bool; p += 5; } else if (!x.compare(p, 4, "null")) p += 4;
        else { char *e; v.n = strtod(x.c_str() + p, &e); v.t = Numb; size_t q = e - x.c_str(); p = q > p ? q : x.size(); }
        return v;
    }
};
inline string Q(const string &s) { string r = "\""; for (char c : s) { if (c == '"' || c == '\\') { r += '\\'; r += c; } else if ((u8)c < 32) r += ' '; else r += c; } return r + "\""; }

// ---------------------------------------------------------------- HTTP : moteur local (127.0.0.1) et téléchargement
inline int HttpLocal(int port, const string &method, const string &path, const string &body, string &out) {
    SOCKET s = socket(AF_INET, SOCK_STREAM, 0); if (s == INVALID_SOCKET) return 0;
    DWORD to = 6000; setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, (char *)&to, sizeof to); setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, (char *)&to, sizeof to);
    sockaddr_in a = {}; a.sin_family = AF_INET; a.sin_port = htons((u_short)port); a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (connect(s, (sockaddr *)&a, sizeof a)) { closesocket(s); return 0; }
    string q = method + " " + path + " HTTP/1.0\r\nHost: 127.0.0.1\r\nContent-Type: application/json; charset=utf-8\r\nX-Agent-UI: 1\r\nContent-Length: " + std::to_string(body.size()) + "\r\n\r\n" + body;
    for (size_t p = 0; p < q.size();) { int k = send(s, q.data() + p, (int)(q.size() - p), 0); if (k <= 0) { closesocket(s); return 0; } p += k; }
    string r; char b[16384]; int k; while ((k = recv(s, b, sizeof b, 0)) > 0) r.append(b, k);
    closesocket(s); size_t h = r.find("\r\n\r\n"); if (h == string::npos || r.size() < 12) return 0;
    out = r.substr(h + 4); return atoi(r.c_str() + 9);
}
// Ferme les programmes de NoctysAI qui tournent encore depuis ce dossier (fenêtre, personnage, serveur), jamais autre chose.
inline void KillDir(const wstring &dir) {
    HWND a = FindWindowW(L"NoctysApp", nullptr); if (a) { PostMessageW(a, WM_APP + 22, 0, 0); for (int i = 0; i < 30 && IsWindow(a); i++) Sleep(100); }
    HANDLE s = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0); if (s == INVALID_HANDLE_VALUE) return; PROCESSENTRY32W e = {sizeof e}; wstring low = Lower(dir) + L"\\";
    for (BOOL ok = Process32FirstW(s, &e); ok; ok = Process32NextW(s, &e)) { if (e.th32ProcessID == GetCurrentProcessId()) continue; HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE | SYNCHRONIZE, FALSE, e.th32ProcessID); if (!p) continue; wchar_t n[2048] = L""; DWORD k = 2048; QueryFullProcessImageNameW(p, 0, n, &k);
        if (Lower(n).compare(0, low.size(), low) == 0) { TerminateProcess(p, 0); WaitForSingleObject(p, 3000); } CloseHandle(p); }
    CloseHandle(s);
}
inline int FreePort() {
    SOCKET s = socket(AF_INET, SOCK_STREAM, 0); sockaddr_in a = {}; a.sin_family = AF_INET; a.sin_addr.s_addr = htonl(INADDR_LOOPBACK); int l = sizeof a;
    bind(s, (sockaddr *)&a, sizeof a); getsockname(s, (sockaddr *)&a, &l); int p = ntohs(a.sin_port); closesocket(s); return p;
}
inline bool Download(const wchar_t *host, const wchar_t *path, string &out, const std::function<bool(double, double)> &prog) {
    HINTERNET s = WinHttpOpen(L"NoctysAI-Setup", 4 /* proxy automatique */, nullptr, nullptr, 0);
    if (!s) s = WinHttpOpen(L"NoctysAI-Setup", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
    WinHttpSetTimeouts(s, 10000, 10000, 20000, 20000);
    HINTERNET c = s ? WinHttpConnect(s, host, 443, 0) : nullptr, r = c ? WinHttpOpenRequest(c, L"GET", path, nullptr, nullptr, nullptr, WINHTTP_FLAG_SECURE) : nullptr;
    bool ok = r && WinHttpSendRequest(r, nullptr, 0, nullptr, 0, 0, 0) && WinHttpReceiveResponse(r, nullptr);
    DWORD code = 0, l = 4, len = 0; if (ok) { WinHttpQueryHeaders(r, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &code, &l, nullptr); ok = code == 200; l = 4; WinHttpQueryHeaders(r, WINHTTP_QUERY_CONTENT_LENGTH | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &len, &l, nullptr); }
    vector<char> b(65536); DWORD n = 0; out.clear();
    while (ok) { if (!WinHttpReadData(r, b.data(), (DWORD)b.size(), &n)) { ok = false; break; } if (!n) break; out.append(b.data(), n); if (!prog((double)out.size(), len)) ok = false; }
    if (len && out.size() != len) ok = false;
    if (!ok) Log(L"téléchargement échoué : " + wstring(host) + L" code " + std::to_wstring(code) + L" erreur " + std::to_wstring(GetLastError()));
    if (r) WinHttpCloseHandle(r); if (c) WinHttpCloseHandle(c); if (s) WinHttpCloseHandle(s);
    return ok;
}

// ---------------------------------------------------------------- programmes (toujours sans fenêtre noire)
extern HANDLE g_job; extern volatile bool g_cancel;
inline HANDLE Spawn(wstring cmd, const wstring &cwd, HANDLE out = nullptr, bool inJob = true, DWORD *pid = nullptr) {
    STARTUPINFOW si = {}; si.cb = sizeof si; PROCESS_INFORMATION pi = {};
    if (out) { si.dwFlags = STARTF_USESTDHANDLES; si.hStdOutput = si.hStdError = out; }
    Log(L"> " + cmd); cmd.push_back(0);
    if (!CreateProcessW(nullptr, &cmd[0], nullptr, nullptr, out != nullptr, CREATE_NO_WINDOW | CREATE_SUSPENDED, nullptr, cwd.empty() ? nullptr : cwd.c_str(), &si, &pi)) { Log(L"  lancement impossible, erreur " + std::to_wstring(GetLastError())); return nullptr; }
    if (inJob && g_job) AssignProcessToJobObject(g_job, pi.hProcess);
    ResumeThread(pi.hThread); CloseHandle(pi.hThread); if (pid) *pid = pi.dwProcessId; return pi.hProcess;
}
// Lance, lit la sortie ligne par ligne, attend. Renvoie le code de sortie (-1 : lancement impossible, -2 : annulé ou trop long).
inline int Exec(const wstring &cmd, const wstring &cwd, const std::function<void(wstring)> &line, DWORD ms = 0, UINT cp = CP_UTF8) {
    SECURITY_ATTRIBUTES sa = {sizeof sa, nullptr, TRUE}; HANDLE r, w; if (!CreatePipe(&r, &w, &sa, 0)) return -1;
    SetHandleInformation(r, HANDLE_FLAG_INHERIT, 0);
    HANDLE p = Spawn(cmd, cwd, w); CloseHandle(w); if (!p) { CloseHandle(r); return -1; }
    string acc; ULONGLONG t0 = GetTickCount64(); bool killed = false;
    for (;;) {
        DWORD av = 0; BOOL ok = PeekNamedPipe(r, nullptr, 0, nullptr, &av, nullptr);
        if (av) { char b[4096]; DWORD n = 0; ReadFile(r, b, std::min<DWORD>(sizeof b, av), &n, nullptr); for (DWORD i = 0; i < n; i++) if (b[i] == '\n' || b[i] == '\r') { if (!Trim(acc).empty()) line(Trim(W(acc, cp))); acc.clear(); } else acc += b[i]; continue; }
        if (WaitForSingleObject(p, ok ? 40 : 0) == WAIT_OBJECT_0) { DWORD left = 0; if (!PeekNamedPipe(r, nullptr, 0, nullptr, &left, nullptr) || !left) break; continue; }
        if (g_cancel || (ms && GetTickCount64() - t0 > ms)) { TerminateProcess(p, 1); killed = true; break; }
        if (!ok) Sleep(40);
    }
    if (!Trim(acc).empty()) line(Trim(W(acc, cp)));
    DWORD code = 1; WaitForSingleObject(p, 2000); GetExitCodeProcess(p, &code); CloseHandle(p); CloseHandle(r);
    Log(L"  code " + std::to_wstring(code)); return killed ? -2 : (int)code;
}
inline wstring FindExe(const wchar_t *n) { wchar_t b[4096]; return SearchPathW(nullptr, n, L".exe", 4096, b, nullptr) ? b : L""; }

// ---------------------------------------------------------------- Python
inline wstring FindPython() {      // 3.10 à 3.13 : versions pour lesquelles toutes les bibliothèques existent déjà compilées
    vector<wstring> c = {L"py -3.12", L"py -3.13", L"py -3.11", L"python", L"py -3"};
    wstring la = Env(L"LOCALAPPDATA"); for (auto v : {L"312", L"313", L"311", L"310"}) { wstring p = la + L"\\Programs\\Python\\Python" + v + L"\\python.exe"; if (Exists(p)) c.push_back(L"\"" + p + L"\""); }
    wstring uv = Env(L"USERPROFILE") + L"\\.local\\bin\\uv.exe"; if (!Exists(uv)) uv = FindExe(L"uv");
    if (!uv.empty()) { wstring f; if (Exec(L"\"" + uv + L"\" python find 3.12", L"", [&](wstring l) { if (Exists(l)) f = l; }, 15000) == 0 && !f.empty()) c.push_back(L"\"" + f + L"\""); }
    for (auto &x : c) {
        vector<wstring> o; int r = Exec(x + L" -c \"import sys;print('%d.%d'%sys.version_info[:2]);print(sys.executable)\"", L"", [&](wstring l) { o.push_back(l); }, 15000, CP_ACP);
        if (r == 0 && o.size() >= 2 && o[0].compare(0, 2, L"3.") == 0) { int m = _wtoi(o[0].c_str() + 2); if (m >= 10 && m <= 13 && Exists(o[1])) { Log(L"Python " + o[0] + L" : " + o[1]); return o[1]; } }
    }
    return L"";
}

// ---------------------------------------------------------------- machine
struct Machine { wstring gpu; double vram = 0, ram = 0; };
inline Machine Detect() {
    Machine m; MEMORYSTATUSEX s = {sizeof s}; GlobalMemoryStatusEx(&s); m.ram = s.ullTotalPhys / 1073741824.0;
    IDXGIFactory *f = nullptr;
    if (SUCCEEDED(CreateDXGIFactory(__uuidof(IDXGIFactory), (void **)&f)) && f) {
        IDXGIAdapter *a; for (UINT i = 0; f->EnumAdapters(i, &a) == S_OK; i++) { DXGI_ADAPTER_DESC d; if (SUCCEEDED(a->GetDesc(&d))) { double g = d.DedicatedVideoMemory / 1073741824.0; if (g > m.vram) { m.vram = g; m.gpu = d.Description; } } a->Release(); }
        f->Release();
    }
    if (m.vram < 1.5) m.vram = 0;      // puce graphique intégrée : ne sert pas aux modèles
    return m;
}
inline wstring RegStr(HKEY root, const wchar_t *key, const wchar_t *name) { wchar_t b[2048]; DWORD n = sizeof b; return RegGetValueW(root, key, name, RRF_RT_REG_SZ, nullptr, b, &n) == ERROR_SUCCESS ? b : L""; }
inline DWORD RegInt(const wchar_t *key, const wchar_t *name, DWORD def) { DWORD v = def, n = 4; return RegGetValueW(HKEY_CURRENT_USER, key, name, RRF_RT_REG_DWORD, nullptr, &v, &n) == ERROR_SUCCESS ? v : def; }
#define UNINST L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NoctysAI"
inline bool IsNoctys(const wstring &d) { return !d.empty() && Exists(d + L"\\backend\\main.py"); }
inline bool IsInstalled(const wstring &d) { return IsNoctys(d) && Exists(d + L"\\venv"); }
inline wstring LinkDir(const wstring &lnk) {
    IShellLinkW *l = nullptr; wstring r;
    if (Exists(lnk) && SUCCEEDED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_IShellLinkW, (void **)&l))) {
        IPersistFile *p = nullptr; wchar_t b[4096] = L""; if (SUCCEEDED(l->QueryInterface(IID_IPersistFile, (void **)&p))) { if (SUCCEEDED(p->Load(lnk.c_str(), STGM_READ))) { l->GetWorkingDirectory(b, 4096); r = b; } p->Release(); } l->Release();
    }
    return r;
}
inline wstring FindExisting() {
    for (auto &d : {RegStr(HKEY_CURRENT_USER, UNINST, L"InstallLocation"), LinkDir(Known(FOLDERID_Desktop) + L"\\NoctysAI.lnk"), LinkDir(Env(L"USERPROFILE") + L"\\Desktop\\NoctysAI.lnk"),
                    LinkDir(Known(FOLDERID_Programs) + L"\\NoctysAI.lnk"), Env(L"LOCALAPPDATA") + L"\\Programs\\NoctysAI"}) if (IsInstalled(d)) return d;
    return L"";
}
// Donne aux raccourcis l'identité « NoctysAI.App » : la fenêtre se range sous l'icône épinglée dans la barre des tâches.
inline void StampLink(const wstring &lnk) {
    IPropertyStore *ps = nullptr; if (!Exists(lnk) || FAILED(SHGetPropertyStoreFromParsingName(lnk.c_str(), nullptr, GPS_READWRITE, __uuidof(IPropertyStore), (void **)&ps))) return;
    PROPERTYKEY k = {{0x9F4C2855, 0x9F79, 0x4B39, {0xA8, 0xD0, 0xE1, 0xD4, 0x2D, 0xE1, 0xD5, 0xF3}}, 5};
    PROPVARIANT v; PropVariantInit(&v); v.vt = VT_LPWSTR; v.pwszVal = (LPWSTR)CoTaskMemAlloc(28); wcscpy(v.pwszVal, L"NoctysAI.App");
    if (SUCCEEDED(ps->SetValue(k, v))) ps->Commit(); PropVariantClear(&v); ps->Release();
}
