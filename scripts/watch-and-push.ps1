<#
.SYNOPSIS
    Continuously watches the repository for file changes and triggers auto-push.ps1
    immediately after a short debounce window.
#>
[CmdletBinding()]
param(
    [string]$RepoPath = '',
    [int]$DebounceSeconds = 3,
    [int]$RetryIntervalSeconds = 60
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($RepoPath)) {
    $RepoPath = Split-Path -Parent $PSScriptRoot
}

$autoPushScript = Join-Path $PSScriptRoot 'auto-push.ps1'
$logDir = Join-Path $env:LOCALAPPDATA 'datachamps-dashboard'
if (-not (Test-Path $logDir)) {
    New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}
$logFile = Join-Path $logDir 'auto-push.log'

function Write-WatcherLog {
    param([string]$Message)
    $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Add-Content -Path $logFile -Value "[$ts] [watcher] $Message" -Encoding UTF8
}

function Test-IgnoredPath {
    param([string]$FullPath)
    if ([string]::IsNullOrWhiteSpace($FullPath)) { return $true }

    $rel = $FullPath
    if ($FullPath.StartsWith($RepoPath, [System.StringComparison]::OrdinalIgnoreCase)) {
        $rel = $FullPath.Substring($RepoPath.Length).TrimStart('\', '/')
    }

    if ([string]::IsNullOrWhiteSpace($rel)) { return $true }

    # Ignore .git, node_modules, dist, logs, and temporary Office/editor files
    if ($rel -match '(^|[\\/])(\.git|node_modules|dist)([\\/]|$)') { return $true }
    $leaf = Split-Path -Leaf $rel
    if ($leaf -like '~$*' -or $leaf -like '*.tmp' -or $leaf -like '*.TMP' -or $leaf -like '*.log' -or $leaf -like '*.swp') {
        return $true
    }

    return $false
}

function Invoke-AutoPushChild {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'powershell.exe'
    $psi.Arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$autoPushScript`" -RepoPath `"$RepoPath`""
    $psi.WorkingDirectory = $RepoPath
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true

    $proc = [System.Diagnostics.Process]::Start($psi)
    $proc.WaitForExit()
    return $proc.ExitCode
}

$mutexName = 'Global\DatachampsDashboardWatcherMutex'
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($false, $mutexName, [ref]$createdNew)
$hasHandle = $false

try {
    try {
        $hasHandle = $mutex.WaitOne(0, $false)
    } catch [System.Threading.AbandonedMutexException] {
        $hasHandle = $true
    }

    if (-not $hasHandle) {
        Write-WatcherLog 'Watcher already running; exiting duplicate instance.'
        exit 0
    }

    if (-not (Test-Path $autoPushScript)) {
        Write-WatcherLog "ERROR: Missing $autoPushScript"
        exit 1
    }

    # Push any pending changes that happened before the watcher started
    $startupCode = Invoke-AutoPushChild
    $pendingRetry = ($startupCode -ne 0)

    $watcher = New-Object System.IO.FileSystemWatcher
    $watcher.Path = $RepoPath
    $watcher.Filter = '*.*'
    $watcher.IncludeSubdirectories = $true
    $watcher.NotifyFilter = [System.IO.NotifyFilters]::FileName -bor
                            [System.IO.NotifyFilters]::DirectoryName -bor
                            [System.IO.NotifyFilters]::LastWrite -bor
                            [System.IO.NotifyFilters]::Size
    $watcher.InternalBufferSize = 65536

    $sourceIds = @('DatachampsFSChanged', 'DatachampsFSCreated', 'DatachampsFSDeleted', 'DatachampsFSRenamed')
    foreach ($id in $sourceIds) {
        Unregister-Event -SourceIdentifier $id -ErrorAction SilentlyContinue
    }

    Register-ObjectEvent -InputObject $watcher -EventName Changed -SourceIdentifier 'DatachampsFSChanged' | Out-Null
    Register-ObjectEvent -InputObject $watcher -EventName Created -SourceIdentifier 'DatachampsFSCreated' | Out-Null
    Register-ObjectEvent -InputObject $watcher -EventName Deleted -SourceIdentifier 'DatachampsFSDeleted' | Out-Null
    Register-ObjectEvent -InputObject $watcher -EventName Renamed -SourceIdentifier 'DatachampsFSRenamed' | Out-Null

    $watcher.EnableRaisingEvents = $true
    Write-WatcherLog "Started watching '$RepoPath' (debounce: ${DebounceSeconds}s)."

    $lastChangeAt = $null
    $lastRetryAt = Get-Date
    $dirty = $false

    try {
        while ($true) {
            $events = @(Get-Event -ErrorAction SilentlyContinue | Where-Object { $_.SourceIdentifier -like 'DatachampsFS*' })
            foreach ($ev in $events) {
                $fullPath = $ev.SourceEventArgs.FullPath
                if (-not (Test-IgnoredPath -FullPath $fullPath)) {
                    $dirty = $true
                    $lastChangeAt = Get-Date
                }
                Remove-Event -EventIdentifier $ev.EventIdentifier -ErrorAction SilentlyContinue
            }

            if ($dirty -and $lastChangeAt -and (((Get-Date) - $lastChangeAt).TotalSeconds -ge $DebounceSeconds)) {
                $dirty = $false
                $lastChangeAt = $null
                $exitCode = Invoke-AutoPushChild
                $pendingRetry = ($exitCode -ne 0)
                $lastRetryAt = Get-Date
            }
            elseif ($pendingRetry -and (((Get-Date) - $lastRetryAt).TotalSeconds -ge $RetryIntervalSeconds)) {
                $exitCode = Invoke-AutoPushChild
                $pendingRetry = ($exitCode -ne 0)
                $lastRetryAt = Get-Date
            }

            Start-Sleep -Milliseconds 500
        }
    }
    finally {
        $watcher.EnableRaisingEvents = $false
        foreach ($id in $sourceIds) {
            Unregister-Event -SourceIdentifier $id -ErrorAction SilentlyContinue
        }
        $watcher.Dispose()
    }
}
catch {
    Write-WatcherLog "UNHANDLED ERROR: $($_.Exception.Message)"
    exit 1
}
finally {
    if ($hasHandle) {
        $mutex.ReleaseMutex()
    }
    $mutex.Dispose()
}
