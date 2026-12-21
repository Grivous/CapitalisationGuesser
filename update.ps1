# Refreshes data.js (market caps, ranks) and logos.png (all logos in one image).
# Usage: powershell -ExecutionPolicy Bypass -File update.ps1
# To add a company: add a line to companies.csv (id = symbol on companiesmarketcap.com).
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
$site = 'https://companiesmarketcap.com'
$minCap = 1e7   # lower end of the scale in index.html
$cols = 16; $cell = 72
$utf8 = New-Object Text.UTF8Encoding $false
$web = New-Object Net.WebClient
$web.Encoding = $utf8

$web.Headers['User-Agent'] = 'Mozilla/5.0'
$caps = @{}; $ranks = @{}
$web.DownloadString("$site/?download=csv") | ConvertFrom-Csv | ForEach-Object { $caps[$_.Symbol] = $_.marketcap; $ranks[$_.Symbol] = $_.Rank }
$list = @([IO.File]::ReadAllText("$PSScriptRoot\companies.csv", $utf8) | ConvertFrom-Csv -Delimiter '|')

New-Item -ItemType Directory -Force "$PSScriptRoot\logos" | Out-Null
$kept = @(foreach ($c in $list) {
  if (-not (($caps[$c.id] -as [double]) -ge $minCap)) { Write-Host "Skipped $($c.id): no market cap, or under $minCap"; continue }
  $f = "$PSScriptRoot\logos\$($c.id).webp"
  if (-not (Test-Path -LiteralPath $f)) {
    $web.Headers['User-Agent'] = 'Mozilla/5.0'
    try { $b = $web.DownloadData("$site/img/company-logos/64/$($c.id).webp") } catch { $b = [byte[]]@() }
    if ($b.Length -lt 12 -or [Text.Encoding]::ASCII.GetString($b, 8, 4) -ne 'WEBP') { Write-Host "Skipped $($c.id): no logo"; continue }
    [IO.File]::WriteAllBytes($f, $b)
  }
  $c
})
if ($kept.Count -lt $list.Count * 0.8) { throw "Only $($kept.Count) of $($list.Count) companies found, nothing written" }

# Edge or Chrome draws the logos on one transparent sheet, in the order of data.js.
$browser = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" | Where-Object { Test-Path $_ } | Select-Object -First 1
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('grandcap-' + [guid]::NewGuid())
New-Item -ItemType Directory $tmp | Out-Null
try {
  $base = ([uri]"$PSScriptRoot\logos\").AbsoluteUri
  $imgs = ($kept | ForEach-Object { "<img src=`"$base$([uri]::EscapeDataString($_.id)).webp`">" }) -join ''
  $html = "<!DOCTYPE html><style>body{margin:0;width:$($cols * $cell)px;display:flex;flex-wrap:wrap}img{width:64px;height:64px;padding:4px;object-fit:contain}</style>$imgs"
  [IO.File]::WriteAllText("$tmp\sheet.html", $html, $utf8)
  $h = [math]::Ceiling($kept.Count / $cols) * $cell
  $a = '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--default-background-color=00000000', '--virtual-time-budget=10000', "--user-data-dir=`"$tmp\profile`"", "--window-size=$($cols * $cell),$h", "--screenshot=`"$tmp\logos.png`"", "`"$(([uri]"$tmp\sheet.html").AbsoluteUri)`""
  Start-Process $browser $a -Wait -WindowStyle Hidden
  if (-not (Test-Path "$tmp\logos.png")) { throw 'Logo sheet not created, nothing written' }
  Copy-Item "$tmp\logos.png" "$PSScriptRoot\logos.png" -Force
} finally { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }

$rows = $kept | ForEach-Object {
  [pscustomobject]@{ id = $_.id; name = $_.name; does = $_.does; country = $_.country; sector = $_.sector; stars = [int]$_.stars; cap = [long]$caps[$_.id]; rank = [int]$ranks[$_.id] } | ConvertTo-Json -Compress
}
$js = "const CAP_DATE = `"$(Get-Date -Format 'yyyy-MM-dd')`";`nconst COMPANIES = [`n" + ($rows -join ",`n") + "`n];`n"
[IO.File]::WriteAllText("$PSScriptRoot\data.js", $js, $utf8)
"$($kept.Count) companies written"
