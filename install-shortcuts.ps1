# PowerShell — cria o atalho "Job Tracker" na Área de Trabalho.
# Depois: clique com o botão direito no atalho > "Mostrar mais opções" > "Fixar na barra de tarefas".
# "Abrir ao ligar o computador" se liga/desliga dentro do programa (tela Configurações).
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$desktop = [Environment]::GetFolderPath('Desktop')
$lnkPath = Join-Path $desktop 'Job Tracker.lnk'

$sh = New-Object -ComObject WScript.Shell
$l = $sh.CreateShortcut($lnkPath)
$l.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
$l.Arguments = '"' + (Join-Path $root 'start.vbs') + '"'
$l.WorkingDirectory = $root
$l.IconLocation = Join-Path $root 'public\img\app.ico'
$l.Description = 'Job Tracker — busca de vagas'
$l.Save()
Write-Output "Atalho criado: $lnkPath"
