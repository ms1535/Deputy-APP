# Puts a "Post Monitor" shortcut on this user's desktop: Edge in app mode at
# http://127.0.0.1:8765/post_monitor.html. It can be pinned to the taskbar.

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$edge = @('C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
          'C:\Program Files\Microsoft\Edge\Application\msedge.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $edge) {
    Write-Host 'Could not find Microsoft Edge.' -ForegroundColor Red
    exit 1
}
$port = 8765
$ini = Get-Content (Join-Path $here 'settings.ini') -ErrorAction SilentlyContinue
$line = $ini | Where-Object { $_ -match '^\s*port\s*=\s*(\d+)' } | Select-Object -First 1
if ($line -match '(\d+)') { $port = [int]$Matches[1] }
$url = "http://127.0.0.1:$port/post_monitor.html"

# Edge itself, in app mode -- not Python. A shortcut to Edge with --app pins to the taskbar as
# its own button; the old one ran pyw.exe, and pinning the open window pinned plain Edge. The
# server this opens is kept running by the "Post Monitor Server" task (5-schedule.bat).
$link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Post Monitor.lnk'
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($link)
$s.TargetPath = $edge
$s.Arguments = "--app=$url"
$s.WorkingDirectory = Split-Path $edge
$ico = Join-Path $here 'icon\post_monitor.ico'
$s.IconLocation = $(if (Test-Path $ico) { "$ico,0" } else { "$edge,0" })
$s.Description = "Opens Post Monitor on this PC ($url)"
$s.Save()

Write-Host ''
Write-Host "Made the shortcut: $link" -ForegroundColor Green
Write-Host 'To pin it: right-click the shortcut on the desktop > Show more options > Pin to taskbar.'
Write-Host 'Use it instead of opening post_monitor.html from G: on this PC.'
