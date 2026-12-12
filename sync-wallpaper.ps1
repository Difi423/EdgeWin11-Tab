param(
    [string]$TargetDir = $PSScriptRoot
)

if (-not $TargetDir) {
    $TargetDir = "$env:USERPROFILE\EdgeWin11Tab"
}

New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
$outFile = Join-Path $TargetDir "win-wallpaper.jpg"

$wpPath = (Get-ItemProperty -Path "HKCU:\Control Panel\Desktop" -Name "WallPaper" -ErrorAction SilentlyContinue).WallPaper

if ($wpPath -and (Test-Path -LiteralPath $wpPath)) {
    Copy-Item -LiteralPath $wpPath -Destination $outFile -Force
    Write-Host "[OK] Скопированы обои: $wpPath -> $outFile" -ForegroundColor Green
    exit 0
}

$cacheDir = Join-Path $env:APPDATA "Microsoft\Windows\Themes"
$cacheFile = Get-ChildItem -Path $cacheDir -Filter "TranscodedWallpaper*" -Force -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1

if ($cacheFile) {
    Copy-Item -LiteralPath $cacheFile.FullName -Destination $outFile -Force
    Write-Host "[OK] Скопирован кэш обоев: $($cacheFile.FullName) -> $outFile" -ForegroundColor Green
    exit 0
}

Write-Host "[!] Не удалось найти текущие обои Windows. Установите картинку фоном рабочего стола в параметрах Windows." -ForegroundColor Yellow
exit 1
