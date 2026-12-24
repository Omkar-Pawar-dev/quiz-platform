param(
    [string]$TargetRef = "HEAD",
    [switch]$AutoConfirm
)

$ErrorActionPreference = "Stop"

$branch = (git rev-parse --abbrev-ref HEAD).Trim()
if ($branch -ne "dev") {
    Write-Error "Switch to 'dev' first (current branch: $branch)."
    exit 1
}

$dirty = git status --porcelain
if ($dirty) {
    Write-Error "Working tree is not clean. Commit or stash changes first."
    exit 1
}

Write-Host "1/3 Running typecheck..." -ForegroundColor Cyan
npm run typecheck
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "2/3 Running tests..." -ForegroundColor Cyan
npm test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "3/3 Running build..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$pending = git log --oneline "origin/dev..$TargetRef"
if (-not $pending) {
    Write-Host "`nNo unpushed commits between origin/dev and $TargetRef." -ForegroundColor Yellow
    exit 0
}

Write-Host "`nUnpushed commits on dev (origin/dev..$TargetRef):" -ForegroundColor Yellow
$pending

if (-not $AutoConfirm) {
    $confirm = Read-Host "`nAll checks passed. Push $TargetRef to origin/dev? (y/N)"
    if ($confirm -notin @("y", "Y", "yes", "YES")) {
        Write-Host "Push cancelled." -ForegroundColor Yellow
        exit 0
    }
}

git push origin "${TargetRef}:refs/heads/dev"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
