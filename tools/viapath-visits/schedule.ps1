# Registers the "ViaPath Visits" task for the Windows user running this.
#   * 00:30 every day -- visits are booked 24 hours ahead, so the day's list is set by then.
#   * At sign-in -- and "run as soon as possible after a missed start", so a PC that was off
#     at 00:30 still pulls the day's report when it comes back.
# Runs only while this user is signed in (no Windows password is stored), windowless (pyw).

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$script = Join-Path $here 'get_visits.py'

$pyw = (Get-Command pyw.exe -ErrorAction SilentlyContinue).Source
if (-not $pyw) {
    Write-Host 'Could not find pyw.exe (the Python launcher). Install Python from python.org first.' -ForegroundColor Red
    exit 1
}

$action   = New-ScheduledTaskAction -Execute $pyw -Argument "-3 `"$script`"" -WorkingDirectory $here
$triggers = @(
    (New-ScheduledTaskTrigger -Daily -At '00:30'),
    (New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME")
)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive

Register-ScheduledTask -TaskName 'ViaPath Visits' -Action $action -Trigger $triggers `
    -Settings $settings -Principal $principal -Force `
    -Description 'Pulls the ViaPath Visitation Activity Report into Deputy APP\Housing - Diet - Visits for Post Monitor.' | Out-Null

Write-Host ''
Write-Host 'Scheduled: "ViaPath Visits" -- 00:30 daily and at sign-in.' -ForegroundColor Green
Write-Host 'To change the time or remove it: Start > Task Scheduler > Task Scheduler Library > ViaPath Visits.'
