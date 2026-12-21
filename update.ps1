# Refreshes data.js (revenues, ranks) and logos.png (all logos in one image).
# Usage: powershell -ExecutionPolicy Bypass -File update.ps1
# To add a company: add a line to companies.csv (id = symbol on companiesmarketcap.com).
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
$site = 'https://companiesmarketcap.com'
$minRevenue = 1e7   # lower end of the scale in index.html
$cols = 16; $cell = 72
$utf8 = New-Object Text.UTF8Encoding $false
$web = New-Object Net.WebClient
$web.Encoding = $utf8

$web.Headers['User-Agent'] = 'Mozilla/5.0'
$revenues = @{}; $ranks = @{}
$web.DownloadString("$site/largest-companies-by-revenue/?download=csv") | ConvertFrom-Csv | ForEach-Object { $revenues[$_.Symbol] = $_.revenue_ttm; $ranks[$_.Symbol] = $_.Rank }
$list = @([IO.File]::ReadAllText("$PSScriptRoot\companies.csv", $utf8) | ConvertFrom-Csv -Delimiter '|')

# The site adds up the last four quarters, but some are not consecutive. The ranking pages list the quarters used:
# when they do not cover 12 months in a row, take the last 12-month figure of the company's own page instead.
[Net.ServicePointManager]::DefaultConnectionLimit = 6
$quarters = @{}; $slugs = @{}
for ($p = 1; $p -le 130 -and ($list | Where-Object { $revenues[$_.id] -and -not $slugs[$_.id] }); $p += 6) {
  $tasks = foreach ($n in $p..($p + 5)) {
    $w = New-Object Net.WebClient; $w.Encoding = $utf8; $w.Headers['User-Agent'] = 'Mozilla/5.0'
    $w.DownloadStringTaskAsync("$site/largest-companies-by-revenue/page/$n/")
  }
  foreach ($t in $tasks) {
    try { $page = $t.GetAwaiter().GetResult() } catch { continue }   # past the last page
    foreach ($row in $page -split '<tr') {
      if ($row -notmatch 'class="rank">[^<]*</span>([^<]+)<') { continue }
      $id = [Net.WebUtility]::HtmlDecode($Matches[1])
      if ($slugs[$id] -or $row -notmatch 'href="/([^/"]+)/revenue/"') { continue }
      $slugs[$id] = $Matches[1]
      if ($row -match 'ttm-dates-info-icon[^>]*tooltip-title="([^"]*)"') { $quarters[$id] = $Matches[1] }
    }
  }
}
foreach ($c in $list) {
  if (-not $revenues[$c.id]) { continue }
  if (-not $slugs[$c.id]) { Write-Host "Not checked $($c.id): not in the ranking pages"; continue }
  if (-not $quarters[$c.id]) { continue }   # a full year
  $q = @([regex]::Matches($quarters[$c.id], '(20\d\d): ([^<]*)') | ForEach-Object { $y = [int]$_.Groups[1].Value; [regex]::Matches($_.Groups[2].Value, 'Q(\d)') | ForEach-Object { $y * 4 + [int]$_.Groups[1].Value } } | Sort-Object -Unique)
  if ($q.Count -eq 4 -and $q[3] - $q[0] -eq 3) { continue }
  $web.Headers['User-Agent'] = 'Mozilla/5.0'
  try { $page = $web.DownloadString("$site/$($slugs[$c.id])/revenue/") } catch { $page = '' }
  $year = [regex]::Matches($page, '"v":([\d.]+),"l":"(TTM|20\d\d)"') | Select-Object -Last 1
  if ($year) { $v = [double]$year.Groups[1].Value; $label = $year.Groups[2].Value }
  elseif (($page -replace '<[^>]*>', '' -replace '\s+', ' ') -match 'In (20\d\d) the company made a revenue of \$([\d.,]+) (Billion|Million)') {
    $label = $Matches[1]; $v = [double]($Matches[2] -replace ',', '') * $(if ($Matches[3] -eq 'Billion') { 1e9 } else { 1e6 })
  } else { $v = 0; $label = 'none' }
  Write-Host ("Not 12 months in a row, {0}: {1:N0} replaced by {2:N0} ({3})" -f $c.id, [double]$revenues[$c.id], $v, $label)
  $revenues[$c.id] = [math]::Round($v)
  $ranks[$c.id] = 1 + @($revenues.Values | Where-Object { [double]$_ -gt $v }).Count
}

New-Item -ItemType Directory -Force "$PSScriptRoot\logos" | Out-Null
$kept = @(foreach ($c in $list) {
  if (-not (($revenues[$c.id] -as [double]) -ge $minRevenue)) { Write-Host "Skipped $($c.id): no revenue, or under $minRevenue"; continue }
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
  [pscustomobject]@{ id = $_.id; name = $_.name; does = $_.does; country = $_.country; sector = $_.sector; stars = [int]$_.stars; revenue = [long]$revenues[$_.id]; rank = [int]$ranks[$_.id] } | ConvertTo-Json -Compress
}
$js = "const DATA_DATE = `"$(Get-Date -Format 'yyyy-MM-dd')`";`nconst COMPANIES = [`n" + ($rows -join ",`n") + "`n];`n"
[IO.File]::WriteAllText("$PSScriptRoot\data.js", $js, $utf8)
"$($kept.Count) companies written"
