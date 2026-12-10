# Derruba o laboratório local (cluster kind + emulador SNMP + ktranslate) e libera a memória do WSL.
# Uso: .\lab\down.ps1            (mantém chave/community em /root/.nr-lab no WSL)
#      .\lab\down.ps1 -Purge     (apaga também /root/.nr-lab)
param([switch]$Purge, [string]$Distro = 'Ubuntu-24.04')
$env:WSL_UTF8 = '1'
$lab = (wsl.exe -d $Distro -u root -- wslpath -a ($PSScriptRoot -replace '\\', '/')).Trim()
$arg = if ($Purge) { '--purge' } else { '' }
wsl.exe -d $Distro -u root -- bash "$lab/wsl/down.sh" $arg

Get-CimInstance Win32_Process -Filter "Name = 'wsl.exe'" | Where-Object { $_.CommandLine -like '*nr-lab-keepalive*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
wsl.exe --terminate $Distro | Out-Null
Write-Host 'Laboratório parado. Para desligar a VM do WSL por completo: wsl --shutdown'
