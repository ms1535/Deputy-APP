# Puts a "Post Monitor" shortcut on this user's desktop. It runs pull_roster.py --open, which
# starts the local server if it isn't running and opens Post Monitor at http://127.0.0.1:8765/
# in Edge -- or brings the Post Monitor window forward if it is already open.

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$pyw = (Get-Command pyw.exe -ErrorAction SilentlyContinue).Source
if (-not $pyw) {
    Write-Host 'Could not find pyw.exe (the Python launcher). Install Python from python.org first.' -ForegroundColor Red
    exit 1
}
$edge = @('C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
          'C:\Program Files\Microsoft\Edge\Application\msedge.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1

$link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Post Monitor.lnk'
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($link)
$s.TargetPath = $pyw
$s.Arguments = "-3 `"$(Join-Path $here 'pull_roster.py')`" --open"
$s.WorkingDirectory = $here
if ($edge) { $s.IconLocation = "$edge,0" }
$s.Description = 'Opens Post Monitor on this PC (http://127.0.0.1:8765/)'
$s.Save()

Write-Host ''
Write-Host "Made the shortcut: $link" -ForegroundColor Green
Write-Host 'Use it instead of opening post_monitor.html from G: on this PC.'
