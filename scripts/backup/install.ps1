# Turns the nightly backup on: copies scripts\backup to %USERPROFILE%\.jg-backup\bin (a path no worktree sweep removes).
# Not %LOCALAPPDATA%: run from inside the Claude app, AppData writes land in the app's private package folder,
# which Task Scheduler cannot see (the 12/6 1:00 AM run failed with 0x8007010B, directory name invalid).
# and registers the Task Scheduler entry "JG site backup", daily at 1:00 AM, run as you, hidden.
# Run again after the scripts change. Turn it off: Unregister-ScheduledTask -TaskName "JG site backup" -Confirm:$false
$ErrorActionPreference = "Stop"
$dest = Join-Path $env:USERPROFILE ".jg-backup\bin"
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item (Join-Path $PSScriptRoot "*.mjs") $dest -Force
# kv.mjs runs this exact wrangler, so nothing is downloaded at 1 AM
npm install --prefix (Join-Path $env:USERPROFILE ".jg-backup") --save-exact --no-audit --no-fund wrangler@4.177.0
if ($LASTEXITCODE) { throw "wrangler did not install" }
$node = (Get-Command node).Source
$action = New-ScheduledTaskAction -Execute $node -Argument "`"$dest\nightly.mjs`""
$trigger = New-ScheduledTaskTrigger -Daily -At 1:00AM
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
Register-ScheduledTask -TaskName "JG site backup" -Action $action -Trigger $trigger -Settings $settings -Description "juliangigola.com records into D:\Dropbox\JG BACKUPS, encrypted (scripts/backup)" -Force | Out-Null
"Installed: JG site backup, daily at 1:00 AM, from $dest"
