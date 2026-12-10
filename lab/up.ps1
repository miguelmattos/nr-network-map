# Sobe o laboratório local a partir do Windows (PowerShell 5.1).
# Pré-requisitos (uma vez): WSL2 + Ubuntu-24.04, lab\wsl\bootstrap.sh e lab\wsl\set-license.sh. Ver README, "Laboratório local".
# Uso: .\lab\up.ps1            (tudo)   |   .\lab\up.ps1 k8s   |   .\lab\up.ps1 snmp
param([ValidateSet('all', 'k8s', 'snmp')][string]$What = 'all', [string]$Distro = 'Ubuntu-24.04')
# (sem $ErrorActionPreference = 'Stop': no PowerShell 5.1 o progresso que o docker escreve no stderr viraria erro)
$env:WSL_UTF8 = '1'

# O WSL desliga a VM quando não há processo aberto; um "sleep infinity" oculto mantém o Docker e o cluster de pé.
$keep = Get-CimInstance Win32_Process -Filter "Name = 'wsl.exe'" | Where-Object { $_.CommandLine -like '*nr-lab-keepalive*' }
if (-not $keep) {
  Start-Process wsl.exe -WindowStyle Hidden -ArgumentList "-d $Distro -u root -- bash -c 'exec -a nr-lab-keepalive sleep infinity'"
}

$lab = (wsl.exe -d $Distro -u root -- wslpath -a ($PSScriptRoot -replace '\\', '/')).Trim()
wsl.exe -d $Distro -u root -- bash "$lab/wsl/up.sh" $What
if ($LASTEXITCODE -ne 0) { throw "up.sh terminou com código $LASTEXITCODE" }
