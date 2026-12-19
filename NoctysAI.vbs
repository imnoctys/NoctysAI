' Ouvre l'application NoctysAI (fenetre native, sans fenetre noire) : c'est ce que fait l'icone du bureau.
' Si l'environnement Python n'est pas encore pret, on passe par le lanceur complet (qui le prepare).
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
dossier = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = dossier
pyw = dossier & "\venv\Scripts\pythonw.exe"
' Fichiers extraits d'un zip telecharge : Windows les marque "venant d'Internet" et demande
' "Voulez-vous executer ce fichier ?" a chaque lancement. On retire cette marque une fois par version.
marque = dossier & "\venv\.debloque"
version = ""
If fso.FileExists(dossier & "\VERSION") Then version = Trim(fso.OpenTextFile(dossier & "\VERSION", 1).ReadAll())
dejaFait = False
If fso.FileExists(marque) Then dejaFait = (Trim(fso.OpenTextFile(marque, 1).ReadAll()) = version)
If fso.FolderExists(dossier & "\venv") And Not dejaFait Then
    shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command ""Get-ChildItem -LiteralPath '" & dossier & "' -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue""", 0, True
    On Error Resume Next
    Set f = fso.CreateTextFile(marque, True)
    f.Write version
    f.Close
    On Error GoTo 0
End If
If fso.FileExists(pyw) And fso.FileExists(dossier & "\outils\app.py") Then
    shell.Run """" & pyw & """ """ & dossier & "\outils\app.py""", 0, False
Else
    shell.Run "cmd /c """"" & dossier & "\start_all.bat"" /silent""", 0, False
End If
