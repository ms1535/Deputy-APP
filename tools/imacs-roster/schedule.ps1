# Registers the "IMACS Roster" task for the Windows user running this.
#   * At sign-in, one minute after -- IMACS is started by its own sign-in task, and this one
#     waits (up to 20 minutes, settings.ini) for IMACS to finish opening before it clicks.
#   * Then it pulls the roster and opens Post Monitor in Edge.
# And the "Post Monitor Server" task, which keeps Post Monitor's local address answering.
# Runs only while this user is signed in (no Windows password is stored), windowless (pyw).

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$script = Join-Path $here 'pull_roster.py'

$pyw = (Get-Command pyw.exe -ErrorAction SilentlyContinue).Source
if (-not $pyw) {
    Write-Host 'Could not find pyw.exe (the Python launcher). Install Python from python.org first.' -ForegroundColor Red
    exit 1
}

$action   = New-ScheduledTaskAction -Execute $pyw -Argument "-3 `"$script`" --at-signin" -WorkingDirectory $here
$trigger  = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$trigger.Delay = 'PT1M'
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 90) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive

Register-ScheduledTask -TaskName 'IMACS Roster' -Action $action -Trigger $trigger `
    -Settings $settings -Principal $principal -Force `
    -Description 'At sign-in: waits for IMACS, saves the E5 Pod Worksheet to Deputy APP\Housing - Diet - Visits, opens Post Monitor.' | Out-Null

# And the same pull whenever the PC is unlocked, but only if today's roster is not on the share
# yet (--if-missing). A PC that sat locked through the sign-in run used to get no roster at all
# until somebody pressed the button by hand.
$unlockTrigger = New-CimInstance -ClientOnly `
    -CimClass (Get-CimClass -Namespace Root/Microsoft/Windows/TaskScheduler -ClassName MSFT_TaskSessionStateChangeTrigger) `
    -Property @{ StateChange = 8; UserId = "$env:USERDOMAIN\$env:USERNAME"; Delay = 'PT10S' }
$uAction = New-ScheduledTaskAction -Execute $pyw -Argument "-3 `"$script`" --at-signin --if-missing" -WorkingDirectory $here
Register-ScheduledTask -TaskName 'IMACS Roster (unlock)' -Action $uAction -Trigger $unlockTrigger `
    -Settings $settings -Principal $principal -Force `
    -Description 'On unlock: if today''s roster is not on the share, pulls it from IMACS.' | Out-Null

# The Post Monitor server (post_monitor_server.py), started at sign-in and left running, so
# the pinned taskbar button -- which opens Edge straight at http://127.0.0.1:8765 -- always has
# something to open. Its own task with no time limit: the roster task's 40 minutes would
# otherwise be the server's too. A second copy exits at once, so starting it twice is harmless.
$server   = New-ScheduledTaskAction -Execute $pyw -Argument "-3 `"$(Join-Path $here 'post_monitor_server.py')`"" -WorkingDirectory $here
$sTrigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
# And every 5 minutes after: while the server is running the new start is skipped (IgnoreNew);
# if it has stopped -- closed in Task Manager, or crashed -- this brings it back within 5 minutes.
$sTrigger.Repetition = (New-ScheduledTaskTrigger -Once -At (Get-Date) `
    -RepetitionInterval (New-TimeSpan -Minutes 5)).Repetition
$sSettings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName 'Post Monitor Server' -Action $server -Trigger $sTrigger `
    -Settings $sSettings -Principal $principal -Force `
    -Description 'Serves Post Monitor from G: at http://127.0.0.1:8765 on this PC only.' | Out-Null
Start-ScheduledTask -TaskName 'Post Monitor Server'

Write-Host ''
Write-Host 'Scheduled: "IMACS Roster" -- at sign-in.' -ForegroundColor Green
Write-Host 'Scheduled: "IMACS Roster (unlock)" -- on unlock, only if today''s roster is missing.' -ForegroundColor Green
Write-Host 'Scheduled: "Post Monitor Server" -- at sign-in, checked every 5 minutes, and started now.' -ForegroundColor Green
Write-Host 'To change or remove it: Start > Task Scheduler > Task Scheduler Library > IMACS Roster.'
