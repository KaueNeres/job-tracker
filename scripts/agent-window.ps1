# PowerShell — acha a janela do terminal do agente pelo título fixo e: check (existe?), min (minimiza) ou show (traz para a frente)
param([Parameter(Mandatory)][string]$Title, [ValidateSet('check', 'min', 'show')][string]$Action = 'check', [int]$WaitSeconds = 0)
Add-Type -Namespace JT -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, System.IntPtr p);
public delegate bool EnumProc(System.IntPtr h, System.IntPtr p);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n);
[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
'@
function Find-AgentWindow {
  $script:found = [System.IntPtr]::Zero
  [JT.Win]::EnumWindows({ param($h, $p)
    $sb = New-Object System.Text.StringBuilder 512
    [void][JT.Win]::GetWindowText($h, $sb, 512)
    if ($sb.ToString() -eq $Title) { $script:found = $h; return $false }
    return $true }, [System.IntPtr]::Zero) | Out-Null
  return $script:found
}
# a janela leva alguns segundos para aparecer depois de abrir: tenta de novo até WaitSeconds
$deadline = (Get-Date).AddSeconds($WaitSeconds)
do { $h = Find-AgentWindow; if ($h -ne [System.IntPtr]::Zero) { break }; Start-Sleep -Milliseconds 300 } while ((Get-Date) -lt $deadline)
if ($h -eq [System.IntPtr]::Zero) { 'none'; exit 0 }
if ($Action -eq 'min') { [void][JT.Win]::ShowWindow($h, 6) }   # 6 = minimizar
if ($Action -eq 'show') { [void][JT.Win]::ShowWindow($h, 9); [void][JT.Win]::SetForegroundWindow($h) }  # 9 = restaurar
'found'
