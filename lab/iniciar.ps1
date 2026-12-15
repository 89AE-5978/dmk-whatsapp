# DMK WhatsApp - laboratório local (Windows). Inicia o conector em segundo plano.
#
#   powershell -ExecutionPolicy Bypass -File lab\iniciar.ps1              modo SIMULADO (padrão, sem WhatsApp)
#   powershell -ExecutionPolicy Bypass -File lab\iniciar.ps1 -Real        modo REAL (Baileys; pede QR de um número de teste)
#   ... -Porta 8099 -Semear                                               outra porta / roda lab\fluxos.js ao subir
#
# Dados de cada modo ficam separados e fora do Git: dados\lab-simulado e dados\lab-real.
param([switch]$Real, [int]$Porta = 8098, [switch]$Semear)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$modo = if ($Real) { 'real' } else { 'simulado' }
$dados = Join-Path $raiz "dados\lab-$modo"
$logs = Join-Path $raiz 'logs'
$pidArq = Join-Path $raiz "dados\lab-$modo.pid"
New-Item -ItemType Directory -Force $dados, $logs | Out-Null

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node não encontrado. Instale o Node 22 ou mais novo (veja NODE_VERSION).' }
if (-not (Test-Path (Join-Path $raiz 'node_modules\@whiskeysockets\baileys'))) {
  Write-Host 'Instalando dependências (npm install)...'
  Push-Location $raiz; npm install --no-audit --no-fund --no-package-lock; Pop-Location
}

if (Test-Path $pidArq) {
  $antigo = Get-Process -Id ([int](Get-Content $pidArq)) -ErrorAction SilentlyContinue
  if ($antigo -and $antigo.ProcessName -eq 'node') { Write-Host "Já está rodando (PID $($antigo.Id)). Use lab\parar.ps1 antes."; exit 0 }
}
$ocupada = Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue
if ($ocupada) { throw "A porta $Porta já está em uso (PID $($ocupada[0].OwningProcess)). Pare o outro serviço ou use -Porta." }

# Chave de administrador local, gerada uma vez (64 hexadecimais). Só serve para este laboratório.
$chave = Join-Path $dados 'admin.key'
if (-not (Test-Path $chave)) {
  node -e "require('fs').writeFileSync(process.argv[1], require('crypto').randomBytes(32).toString('hex'), { mode: 0o600 })" $chave
  Write-Host "Chave de administrador criada em $chave"
}

$simulado = if ($Real) { '0' } else { '1' }
$node = (Get-Command node).Source
$saida = Join-Path $logs "lab-$modo.log"; $erros = Join-Path $logs "lab-$modo.erros.log"
# Lançado pelo WMI, e não por Start-Process: assim o conector não herda o terminal/canal de quem o iniciou
# (com Start-Process, um "iniciar.ps1 | ..." ficava preso esperando o conector terminar).
$linha = "cmd.exe /d /s /c `"set `"DMK_WA_DADOS=$dados`"&& set `"DMK_WA_PORTA=$Porta`"&& set `"DMK_WA_SIMULADO=$simulado`"&& `"$node`" conector.js 1>>`"$saida`" 2>>`"$erros`"`""
$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $linha; CurrentDirectory = $raiz }
if ($r.ReturnValue -ne 0) { throw "Não consegui iniciar o conector (Win32_Process.Create = $($r.ReturnValue))." }

$ok = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  try { $h = Invoke-RestMethod "http://127.0.0.1:$Porta/health" -TimeoutSec 2; $ok = $true; break } catch {}
  if (-not (Get-Process -Id $r.ProcessId -ErrorAction SilentlyContinue)) { break }
}
if (-not $ok) { Get-Content $saida, $erros -ErrorAction SilentlyContinue | Select-Object -Last 20; throw 'O conector não subiu. Veja os logs acima.' }
$nodePid = (Get-NetTCPConnection -LocalPort $Porta -State Listen | Select-Object -First 1).OwningProcess
Set-Content -Path $pidArq -Value $nodePid -Encoding ascii

Write-Host ''
Write-Host "DMK WhatsApp $($h.versao) rodando - modo $($modo.ToUpper()) - PID $nodePid"
Write-Host "  Painel:  http://127.0.0.1:$Porta/painel"
Write-Host "  Chave:   $chave   (cole no painel; mostrar: Get-Content '$chave')"
Write-Host "  Logs:    $saida"
Write-Host "  Parar:   powershell -ExecutionPolicy Bypass -File lab\parar.ps1$(if ($Real) { ' -Real' })"
if ($Real) { Write-Host '  ATENÇÃO: modo real. Ler o QR vincula um número de WhatsApp de verdade - use só um número de teste.' }

if ($Semear -and -not $Real) { Write-Host ''; Push-Location $raiz; node lab\fluxos.js; Pop-Location }
