# DMK WhatsApp - laboratório local (Windows). Para o conector iniciado por lab\iniciar.ps1.
#   powershell -ExecutionPolicy Bypass -File lab\parar.ps1          (modo simulado)
#   powershell -ExecutionPolicy Bypass -File lab\parar.ps1 -Real    (modo real)
param([switch]$Real)
$raiz = Split-Path -Parent $PSScriptRoot
$modo = if ($Real) { 'real' } else { 'simulado' }
$pidArq = Join-Path $raiz "dados\lab-$modo.pid"
if (-not (Test-Path $pidArq)) { Write-Host "Nada rodando no modo $modo."; exit 0 }
$id = [int](Get-Content $pidArq)
$p = Get-Process -Id $id -ErrorAction SilentlyContinue
if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $id -Confirm:$false; Write-Host "Conector parado (PID $id, modo $modo)." }
else { Write-Host "O processo $id não está mais rodando." }
Remove-Item $pidArq -Confirm:$false
