/* Setup-NoctysAI.exe : un seul fichier qui contient tout NoctysAI.
 * Le zip de NoctysAI est collé à la fin de l'exécutable : [exe][zip][taille sur 8 octets]["NOCTYSZ1"].
 * Il est extrait dans un dossier temporaire (tar.exe de Windows, sinon PowerShell), puis outils\setup_exe.ps1
 * ouvre la fenêtre d'installation (nouvelle installation ou mise à jour qui garde tout).
 * Compilé depuis n'importe quel système : python -m ziglang cc -target x86_64-windows-gnu ... (voir fabriquer.py) */
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <stdio.h>
#include <wchar.h>

static void fail(const wchar_t *msg) {
    MessageBoxW(NULL, msg, L"NoctysAI", MB_OK | MB_ICONERROR);
    ExitProcess(1);
}

static DWORD run(wchar_t *cmd, BOOL hidden) {
    STARTUPINFOW si; PROCESS_INFORMATION pi; DWORD code = 1;
    ZeroMemory(&si, sizeof si); si.cb = sizeof si;
    if (hidden) { si.dwFlags = STARTF_USESHOWWINDOW; si.wShowWindow = SW_HIDE; }
    if (!CreateProcessW(NULL, cmd, NULL, NULL, FALSE, hidden ? CREATE_NO_WINDOW : 0, NULL, NULL, &si, &pi)) return 9999;
    WaitForSingleObject(pi.hProcess, INFINITE);
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
    return code;
}

int WINAPI wWinMain(HINSTANCE h, HINSTANCE p, PWSTR args, int show) {
    (void)h; (void)p; (void)args; (void)show;
    wchar_t self[MAX_PATH * 2], tmp[MAX_PATH], dir[MAX_PATH * 2], zip[MAX_PATH * 2], src[MAX_PATH * 2], ps1[MAX_PATH * 2];
    static wchar_t cmd[8192];
    if (!GetModuleFileNameW(NULL, self, MAX_PATH * 2)) fail(L"Impossible de lire l'installateur.");

    FILE *f = _wfopen(self, L"rb");
    if (!f) fail(L"Impossible d'ouvrir l'installateur.");
    unsigned char tail[16];
    _fseeki64(f, -16, SEEK_END);
    if (fread(tail, 1, 16, f) != 16 || memcmp(tail + 8, "NOCTYSZ1", 8) != 0)
        fail(L"Installateur incomplet ou abîmé : retélécharge Setup-NoctysAI.exe.");
    unsigned long long size = 0;
    for (int i = 7; i >= 0; i--) size = (size << 8) | tail[i];
    long long end = _ftelli64(f);
    if (size == 0 || (long long)size > end - 16) fail(L"Installateur abîmé : retélécharge Setup-NoctysAI.exe.");

    GetTempPathW(MAX_PATH, tmp);
    _snwprintf(dir, MAX_PATH * 2, L"%lsNoctysAI-setup-%lu", tmp, (unsigned long)GetTickCount());
    CreateDirectoryW(dir, NULL);
    _snwprintf(zip, MAX_PATH * 2, L"%ls\\NoctysAI.zip", dir);
    FILE *o = _wfopen(zip, L"wb");
    if (!o) fail(L"Impossible d'écrire dans le dossier temporaire.");
    _fseeki64(f, end - 16 - (long long)size, SEEK_SET);
    static unsigned char buf[1 << 20];
    unsigned long long left = size;
    while (left) {
        size_t n = (size_t)(left < sizeof buf ? left : sizeof buf);
        if (fread(buf, 1, n, f) != n || fwrite(buf, 1, n, o) != n) fail(L"Extraction impossible (disque plein ?).");
        left -= n;
    }
    fclose(o); fclose(f);

    /* tar.exe est livré avec Windows 10/11 et lit les zip ; sinon PowerShell */
    _snwprintf(cmd, 8192, L"tar.exe -xf \"%ls\" -C \"%ls\"", zip, dir);
    if (run(cmd, TRUE) != 0) {
        _snwprintf(cmd, 8192, L"powershell.exe -NoProfile -ExecutionPolicy Bypass -Command \"Expand-Archive -LiteralPath '%ls' -DestinationPath '%ls' -Force\"", zip, dir);
        if (run(cmd, TRUE) != 0) fail(L"Impossible d'extraire NoctysAI.");
    }
    _snwprintf(src, MAX_PATH * 2, L"%ls\\NoctysAI", dir);
    _snwprintf(ps1, MAX_PATH * 2, L"%ls\\outils\\setup_exe.ps1", src);
    if (GetFileAttributesW(ps1) == INVALID_FILE_ATTRIBUTES) fail(L"Paquet incomplet : retélécharge Setup-NoctysAI.exe.");
    _snwprintf(cmd, 8192, L"powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%ls\" -Source \"%ls\" -Zip \"%ls\"", ps1, src, zip);
    DWORD code = run(cmd, TRUE);
    return (int)code;
}
