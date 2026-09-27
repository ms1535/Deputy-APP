# Registers the "IMACS Roster" task for the Windows user running this.
#   * At sign-in, one minute after -- IMACS is started by its own sign-in task, and this one
#     waits (up to 20 minutes, settings.ini) for IMACS to finish opening before it clicks.
#   * Then it pulls the roster and opens Post Monitor in Edge.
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
    -ExecutionTimeLimit (New-TimeSpan -Minutes 40) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive

Register-ScheduledTask -TaskName 'IMACS Roster' -Action $action -Trigger $trigger `
    -Settings $settings -Principal $principal -Force `
    -Description 'At sign-in: waits for IMACS, saves the E5 Pod Worksheet to Deputy APP\Housing - Diet - Visits, opens Post Monitor.' | Out-Null

Write-Host ''
Write-Host 'Scheduled: "IMACS Roster" -- at sign-in.' -ForegroundColor Green
Write-Host 'To change or remove it: Start > Task Scheduler > Task Scheduler Library > IMACS Roster.'
