# Mola Arena sunucusunu bu bilgisayarda başlatır.
# Cloudflare'in cloudflared aracı kuruluysa dışarıdan erişim için geçici bir tünel de açar.
#   .\baslat.ps1            sunucu + tünel (cloudflared varsa)
#   .\baslat.ps1 -Yerel     sadece bu bilgisayar ve emülatör için, tünel yok
#   .\baslat.ps1 -Port 9000
param(
    [int]$Port = 8080,
    [switch]$Yerel
)
$ErrorActionPreference = "Stop"
$sunucuKlasoru = Split-Path -Parent $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js bulunamadı. Kurmak için: winget install OpenJS.NodeJS.LTS" -ForegroundColor Red
    exit 1
}

Push-Location $sunucuKlasoru
try {
    if (-not (Test-Path (Join-Path $sunucuKlasoru "node_modules"))) {
        Write-Host "Paketler kuruluyor (bir kez)..."
        npm ci --omit=dev
        if ($LASTEXITCODE -ne 0) { throw "npm ci başarısız oldu" }
    }

    $env:PORT = "$Port"
    $node = Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $sunucuKlasoru -NoNewWindow -PassThru
    $tunel = $null

    $hazir = $false
    for ($i = 0; $i -lt 20 -and -not $hazir; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            $r = Invoke-WebRequest -Uri "http://localhost:$Port/health" -UseBasicParsing -TimeoutSec 2
            $hazir = ($r.StatusCode -eq 200)
        } catch { }
    }
    if (-not $hazir) { throw "Sunucu $Port portunda açılmadı. Port başka bir program tarafından kullanılıyor olabilir." }

    Write-Host ""
    Write-Host "Sunucu çalışıyor." -ForegroundColor Green
    Write-Host "  Bu bilgisayardaki emülatör için adres:  ws://10.0.2.2:$Port/ws"
    Write-Host "  Aynı ağdaki cihazlar için:             ws://<bu bilgisayarın IP adresi>:$Port/ws"

    $cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($Yerel) {
        Write-Host "  Tünel açılmadı (-Yerel)."
    } elseif (-not $cloudflared) {
        Write-Host "  Dışarıdan erişim için cloudflared kurulu değil. Kurmak için: winget install --id Cloudflare.cloudflared" -ForegroundColor Yellow
    } else {
        $log = Join-Path $env:TEMP "mola-arena-tunel.log"
        Remove-Item $log -ErrorAction SilentlyContinue
        $tunel = Start-Process -FilePath $cloudflared.Source `
            -ArgumentList @("tunnel", "--no-autoupdate", "--url", "http://localhost:$Port", "--logfile", "`"$log`"") `
            -WindowStyle Hidden -PassThru
        $adres = $null
        for ($i = 0; $i -lt 60 -and -not $adres; $i++) {
            Start-Sleep -Milliseconds 500
            if (Test-Path $log) {
                $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1
                if ($m) { $adres = $m.Matches[0].Value }
            }
        }
        if ($adres) {
            $wss = $adres -replace '^https://', 'wss://'
            Write-Host ""
            Write-Host "Dışarıdan erişim açık (adres her başlatmada değişir):" -ForegroundColor Green
            Write-Host "  Uygulamanın Ayarlar ekranına yaz:  $wss/ws" -ForegroundColor Cyan
            Write-Host "  Tarayıcıda kontrol:                $adres/health"
        } else {
            Write-Host "Tünel adresi 30 sn içinde gelmedi. Ayrıntı: $log" -ForegroundColor Yellow
        }
    }

    Write-Host ""
    Write-Host "Durdurmak için bu pencerede Ctrl+C'ye bas veya pencereyi kapat."
    Wait-Process -Id $node.Id
}
finally {
    if ($tunel -and -not $tunel.HasExited) { Stop-Process -Id $tunel.Id -Force -ErrorAction SilentlyContinue }
    if ($node -and -not $node.HasExited) { Stop-Process -Id $node.Id -Force -ErrorAction SilentlyContinue }
    Pop-Location
}
