' VBScript — abre o Job Tracker sem janela preta.
' Se o servidor já estiver rodando, só abre a janela do app.
Option Explicit
Dim sh, fso, dir, http, running
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)

running = False
On Error Resume Next
Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
http.setTimeouts 1000, 1000, 1000, 1000
http.Open "GET", "http://127.0.0.1:5180/api/status", False
http.Send
If Err.Number = 0 Then running = (http.Status = 200)
Err.Clear
On Error GoTo 0

sh.CurrentDirectory = dir
If Not running Then
  sh.Run "node --disable-warning=ExperimentalWarning server.js", 0, False
  WScript.Sleep 1500
End If
sh.Run "node """ & dir & "\tools\open-app.mjs""", 0, False
