<#
.SYNOPSIS
    Automatically commits and pushes new workspace changes to GitHub (origin/main).
#>
[CmdletBinding()]
param(
    [string]$RepoPath = ''
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($RepoPath)) {
    $RepoPath = Split-Path -Parent $PSScriptRoot
}

$logDir = Join-Path $env:LOCALAPPDATA 'datachamps-dashboard'
if (-not (Test-Path $logDir)) {
    New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}
$logFile = Join-Path $logDir 'auto-push.log'

# Keep log file compact
if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 512KB)) {
    $tail = Get-Content $logFile -Tail 400
    Set-Content -Path $logFile -Value $tail -Encoding UTF8
}

function Write-Log {
    param([string]$Message)
    $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Add-Content -Path $logFile -Value "[$ts] $Message" -Encoding UTF8
}

function Resolve-GitExecutable {
    $cmd = Get-Command git -ErrorAction SilentlyContinue
    if ($cmd -and (Test-Path $cmd.Source)) {
        return $cmd.Source
    }

    $candidates = @(
        'C:\Program Files\Git\cmd\git.exe',
        'C:\Program Files (x86)\Git\cmd\git.exe',
        (Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd\git.exe')
    )
    foreach ($path in $candidates) {
        if (Test-Path $path) {
            return $path
        }
    }

    $ghDesktopPattern = Join-Path $env:LOCALAPPDATA 'GitHubDesktop\app-*\resources\app\git\cmd\git.exe'
    $ghGit = Get-ChildItem -Path $ghDesktopPattern -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending |
        Select-Object -First 1
    if ($ghGit) {
        return $ghGit.FullName
    }

    return $null
}

# Prevent overlapping runs across trigger intervals
$mutexName = 'Global\DatachampsDashboardAutoPushMutex'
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
        Write-Log 'Skipped: previous auto-push run is still in progress.'
        exit 0
    }

    $gitExe = Resolve-GitExecutable
    if (-not $gitExe) {
        Write-Log 'ERROR: git.exe could not be located.'
        exit 1
    }

    if (-not (Test-Path (Join-Path $RepoPath '.git'))) {
        Write-Log "ERROR: '$RepoPath' is not a git repository."
        exit 1
    }

    if (Test-Path (Join-Path $RepoPath '.git\index.lock')) {
        Write-Log 'Skipped: .git/index.lock exists (another git operation is running).'
        exit 0
    }

    Set-Location -Path $RepoPath

    # Ensure GitHub Desktop's git helper binaries (like git-credential-manager) are on PATH
    $gitDir = Split-Path -Parent $gitExe
    $gitParent = Split-Path -Parent $gitDir
    $mingwBin = Join-Path $gitParent 'mingw64\bin'
    $usrBin = Join-Path $gitParent 'usr\bin'
    $env:PATH = "$gitDir;$mingwBin;$usrBin;$env:PATH"

    $branch = (& $gitExe rev-parse --abbrev-ref HEAD 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($branch)) {
        Write-Log "ERROR: Could not determine current branch: $branch"
        exit 1
    }
    if ($branch -eq 'HEAD') {
        Write-Log 'Skipped: repository is in detached HEAD state.'
        exit 0
    }

    $statusLines = @(& $gitExe status --porcelain | Where-Object { $_ -and $_.Trim() -ne '' })
    if ($LASTEXITCODE -ne 0) {
        Write-Log 'ERROR: git status failed.'
        exit 1
    }

    if ($statusLines.Count -gt 0) {
        & $gitExe add -A | Out-Null
        if ($LASTEXITCODE -ne 0) {
            Write-Log 'ERROR: git add -A failed (a file may be locked by another app).'
            exit 1
        }

        $stagedFiles = @(& $gitExe diff --cached --name-only | Where-Object { $_ -and $_.Trim() -ne '' })
        if ($stagedFiles.Count -gt 0) {
            $summaryFiles = if ($stagedFiles.Count -le 3) {
                $stagedFiles -join ', '
            } else {
                "$($stagedFiles[0..2] -join ', ') (+$($stagedFiles.Count - 3) more)"
            }
            $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm'
            $commitMsg = "Auto-sync: $summaryFiles ($stamp)"

            $commitOut = (& $gitExe commit -m $commitMsg 2>&1 | Out-String).Trim()
            if ($LASTEXITCODE -ne 0) {
                Write-Log "ERROR: git commit failed: $commitOut"
                exit 1
            }
            Write-Log "Committed: $commitMsg"
        }
    }

    # Check if there are commits ahead of origin/<branch>
    & $gitExe fetch origin $branch 2>&1 | Out-Null
    & $gitExe show-ref --verify --quiet "refs/remotes/origin/$branch"
    $hasRemoteBranch = ($LASTEXITCODE -eq 0)

    if ($hasRemoteBranch) {
        $counts = (& $gitExe rev-list --left-right --count "origin/$branch...HEAD" 2>&1 | Out-String).Trim()
        if ($LASTEXITCODE -ne 0) {
            Write-Log "ERROR: rev-list failed: $counts"
            exit 1
        }
        $parts = $counts -split '\s+'
        $behind = [int]$parts[0]
        $ahead = [int]$parts[1]

        if ($ahead -eq 0) {
            exit 0
        }

        if ($behind -gt 0) {
            $rebaseOut = (& $gitExe rebase "origin/$branch" 2>&1 | Out-String).Trim()
            if ($LASTEXITCODE -ne 0) {
                & $gitExe rebase --abort 2>&1 | Out-Null
                Write-Log "ERROR: Rebase conflict with origin/$branch; aborted rebase. Details: $rebaseOut"
                exit 1
            }
            Write-Log "Rebased $ahead local commit(s) onto origin/$branch."
        }
    }

    $pushOut = (& $gitExe push origin $branch 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) {
        Write-Log "ERROR: git push failed: $pushOut"
        exit 1
    }

    Write-Log "Pushed to origin/$branch successfully."
    exit 0
}
catch {
    Write-Log "UNHANDLED ERROR: $($_.Exception.Message)"
    exit 1
}
finally {
    if ($hasHandle) {
        $mutex.ReleaseMutex()
    }
    $mutex.Dispose()
}
