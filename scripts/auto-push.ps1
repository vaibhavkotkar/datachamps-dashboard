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

function Invoke-Git {
    param(
        [Parameter(Mandatory = $true)][string]$GitExe,
        [Parameter(Mandatory = $true)][string[]]$Args
    )
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $raw = @(& $GitExe @Args 2>&1)
        $code = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $prevEap
    }
    $lines = @($raw | ForEach-Object { $_.ToString() } | Where-Object { $_ -ne '' })
    return [PSCustomObject]@{
        ExitCode = $code
        Lines    = $lines
        Text     = ($lines -join "`n").Trim()
    }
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
    $env:GCM_INTERACTIVE = 'never'
    $env:GIT_TERMINAL_PROMPT = '0'

    $branchRes = Invoke-Git -GitExe $gitExe -Args @('rev-parse', '--abbrev-ref', 'HEAD')
    $branch = $branchRes.Text
    if ($branchRes.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($branch)) {
        Write-Log "ERROR: Could not determine current branch: $branch"
        exit 1
    }
    if ($branch -eq 'HEAD') {
        Write-Log 'Skipped: repository is in detached HEAD state.'
        exit 0
    }

    $statusRes = Invoke-Git -GitExe $gitExe -Args @('status', '--porcelain')
    if ($statusRes.ExitCode -ne 0) {
        Write-Log "ERROR: git status failed: $($statusRes.Text)"
        exit 1
    }

    if ($statusRes.Lines.Count -gt 0) {
        $addRes = Invoke-Git -GitExe $gitExe -Args @('add', '-A')
        if ($addRes.ExitCode -ne 0) {
            Write-Log "ERROR: git add -A failed (a file may be locked by another app): $($addRes.Text)"
            exit 1
        }

        $stagedRes = Invoke-Git -GitExe $gitExe -Args @('diff', '--cached', '--name-only')
        $stagedFiles = $stagedRes.Lines
        if ($stagedFiles.Count -gt 0) {
            $summaryFiles = if ($stagedFiles.Count -le 3) {
                $stagedFiles -join ', '
            } else {
                "$($stagedFiles[0..2] -join ', ') (+$($stagedFiles.Count - 3) more)"
            }
            $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm'
            $commitMsg = "Auto-sync: $summaryFiles ($stamp)"

            $commitRes = Invoke-Git -GitExe $gitExe -Args @('commit', '-m', $commitMsg)
            if ($commitRes.ExitCode -ne 0) {
                Write-Log "ERROR: git commit failed: $($commitRes.Text)"
                exit 1
            }
            Write-Log "Committed: $commitMsg"
        }
    }

    # Check if there are commits ahead of origin/<branch>
    $fetchRes = Invoke-Git -GitExe $gitExe -Args @('fetch', 'origin', $branch)
    if ($fetchRes.ExitCode -ne 0) {
        Write-Log "ERROR: git fetch origin $branch failed: $($fetchRes.Text)"
        exit 1
    }

    $showRefRes = Invoke-Git -GitExe $gitExe -Args @('show-ref', '--verify', '--quiet', "refs/remotes/origin/$branch")
    $hasRemoteBranch = ($showRefRes.ExitCode -eq 0)

    if ($hasRemoteBranch) {
        $revRes = Invoke-Git -GitExe $gitExe -Args @('rev-list', '--left-right', '--count', "origin/$branch...HEAD")
        if ($revRes.ExitCode -ne 0) {
            Write-Log "ERROR: rev-list failed: $($revRes.Text)"
            exit 1
        }
        $parts = $revRes.Text -split '\s+'
        $behind = [int]$parts[0]
        $ahead = [int]$parts[1]

        if ($ahead -eq 0) {
            exit 0
        }

        if ($behind -gt 0) {
            $rebaseRes = Invoke-Git -GitExe $gitExe -Args @('rebase', "origin/$branch")
            if ($rebaseRes.ExitCode -ne 0) {
                Invoke-Git -GitExe $gitExe -Args @('rebase', '--abort') | Out-Null
                Write-Log "ERROR: Rebase conflict with origin/$branch; aborted rebase. Details: $($rebaseRes.Text)"
                exit 1
            }
            Write-Log "Rebased $ahead local commit(s) onto origin/$branch."
        }
    }

    $pushRes = Invoke-Git -GitExe $gitExe -Args @('push', 'origin', $branch)
    if ($pushRes.ExitCode -ne 0) {
        Write-Log "ERROR: git push failed: $($pushRes.Text)"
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
