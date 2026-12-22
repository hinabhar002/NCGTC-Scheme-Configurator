param(
  [ValidateSet("Install", "Uninstall", "Run")]
  [string]$Mode = "Install",

  [ValidatePattern("^(?:[01]\d|2[0-3]):[0-5]\d$")]
  [string]$At = "02:00",

  [ValidateRange(1, 30)]
  [int]$EveryDays = 1,

  [string]$TaskName = "NCGTC Local MySQL Backup",

  [string]$NodePath,

  [string]$MySqlBinDir
)

$ErrorActionPreference = "Stop"
$rootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$backupDir = Join-Path $rootDir "backups\mysql"
$logDir = Join-Path $backupDir "logs"
$scriptPath = Join-Path $PSScriptRoot "mysql-backup.mjs"

function Write-SafeFailure {
  param([string]$Message)
  [Console]::Error.WriteLine($Message)
}

try {
  if ($Mode -eq "Uninstall") {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Output "Removed scheduled task '$TaskName' (if it existed)."
    exit 0
  }

  if ($Mode -eq "Install") {
    if (-not (Test-Path (Join-Path $rootDir ".env") -PathType Leaf)) {
      throw "The project .env file is missing. Configure local MySQL before installing scheduled backups."
    }

    $nodeCommand = Get-Command "node.exe" -ErrorAction Stop
    $dumpCommand = Get-Command "mysqldump.exe" -ErrorAction Stop
    $mysqlCommand = Get-Command "mysql.exe" -ErrorAction Stop
    $NodePath = $nodeCommand.Source
    $MySqlBinDir = Split-Path -Parent $dumpCommand.Source
    if ((Split-Path -Parent $mysqlCommand.Source) -ne $MySqlBinDir) {
      throw "mysql.exe and mysqldump.exe must be available from the same MySQL bin directory."
    }

    $scheduledAt = [DateTime]::Today.Add([TimeSpan]::ParseExact($At, "hh\:mm", [Globalization.CultureInfo]::InvariantCulture))
    $trigger = New-ScheduledTaskTrigger -Daily -At $scheduledAt -DaysInterval $EveryDays
    $principal = New-ScheduledTaskPrincipal `
      -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) `
      -LogonType S4U `
      -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet `
      -StartWhenAvailable `
      -AllowStartIfOnBatteries `
      -DontStopIfGoingOnBatteries `
      -MultipleInstances IgnoreNew `
      -ExecutionTimeLimit (New-TimeSpan -Hours 6)

    $powerShell = (Get-Command "powershell.exe" -ErrorAction Stop).Source
    $arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Mode Run -NodePath `"$NodePath`" -MySqlBinDir `"$MySqlBinDir`""
    $action = New-ScheduledTaskAction `
      -Execute $powerShell `
      -Argument $arguments `
      -WorkingDirectory $rootDir

    Register-ScheduledTask `
      -TaskName $TaskName `
      -Description "Creates a validated local MySQL backup for the NCGTC Scheme Configurator." `
      -Action $action `
      -Trigger $trigger `
      -Principal $principal `
      -Settings $settings `
      -Force | Out-Null

    Write-Output "Installed '$TaskName' to run every $EveryDays day(s) at $At."
    Write-Output "Scheduled runs write logs under backups\mysql\logs. No database credentials are stored in the task."
    exit 0
  }

  if (-not $NodePath -or -not (Test-Path $NodePath -PathType Leaf)) {
    throw "The scheduled Node.js executable is unavailable. Reinstall the task from this project."
  }
  if (-not $MySqlBinDir -or -not (Test-Path (Join-Path $MySqlBinDir "mysqldump.exe") -PathType Leaf)) {
    throw "The scheduled MySQL client is unavailable. Reinstall the task after adding MySQL to PATH."
  }

  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
  $stamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
  $logPath = Join-Path $logDir "scheduled-$stamp.log"
  $stdoutPath = Join-Path $logDir "scheduled-$stamp.stdout.tmp"
  $stderrPath = Join-Path $logDir "scheduled-$stamp.stderr.tmp"
  $env:PATH = "$MySqlBinDir;$env:PATH"

  try {
    $process = Start-Process `
      -FilePath $NodePath `
      -ArgumentList "`"$scriptPath`" backup" `
      -WorkingDirectory $rootDir `
      -NoNewWindow `
      -Wait `
      -PassThru `
      -RedirectStandardOutput $stdoutPath `
      -RedirectStandardError $stderrPath

    if (Test-Path $stdoutPath) {
      Get-Content $stdoutPath | Add-Content -Path $logPath
    }
    if (Test-Path $stderrPath) {
      Get-Content $stderrPath | Add-Content -Path $logPath
    }

    if ($process.ExitCode -ne 0) {
      Add-Content -Path $logPath -Value "FAILED: backup command exited with code $($process.ExitCode)."
      Write-SafeFailure "Scheduled MySQL backup failed (exit code $($process.ExitCode)). See $logPath."
      exit $process.ExitCode
    }

    Add-Content -Path $logPath -Value "SUCCESS: scheduled MySQL backup completed."
    Write-Output "Scheduled MySQL backup completed. See $logPath."
    exit 0
  } finally {
    Remove-Item $stdoutPath, $stderrPath -Force -ErrorAction SilentlyContinue
  }
} catch {
  Write-SafeFailure "MySQL backup scheduler failed. Check the task configuration and local MySQL setup; database credentials were not included."
  exit 1
}
