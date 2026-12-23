# PigeonLab installer for Windows (FR-INS-1, FR-INS-2).
#
#   irm https://raw.githubusercontent.com/CodeNerd-Utkarsh/pigeonlab/main/scripts/install.ps1 | iex
#
# Settings (environment variables):
#   PIGEONLAB_DIR       where to install (default: %USERPROFILE%\pigeonlab)
#   PIGEONLAB_REF       branch or tag to install (default: main)
#   PIGEONLAB_REPO      git URL or path to clone from (default: the GitHub repo)
#   PIGEONLAB_NO_START  set to 1 to install without starting
#
# Runs through `iex`, so it never calls `exit` (that would close your PowerShell window).
# Errors are thrown instead.

function Install-PigeonLab {
  $ErrorActionPreference = 'Stop'

  $repo = if ($env:PIGEONLAB_REPO) { $env:PIGEONLAB_REPO } else { 'https://github.com/CodeNerd-Utkarsh/pigeonlab.git' }
  $ref = if ($env:PIGEONLAB_REF) { $env:PIGEONLAB_REF } else { 'main' }
  $dir = if ($env:PIGEONLAB_DIR) { $env:PIGEONLAB_DIR } else { Join-Path $HOME 'pigeonlab' }
  $minNode = 22

  function Say([string]$message) { Write-Host "[pigeonlab] $message" }

  Say "Installing PigeonLab into $dir"

  # Prerequisites. We never install them for you (FR-INS-2).
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw '[pigeonlab] git is required. Install it from https://git-scm.com/download/win (or: winget install Git.Git), then open a new PowerShell window.'
  }
  if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "[pigeonlab] Node.js $minNode or later (with npm) is required. Install the LTS version from https://nodejs.org/en/download, then open a new PowerShell window."
  }
  $nodeMajor = [int](node -p "process.versions.node.split('.')[0]")
  if ($nodeMajor -lt $minNode) {
    throw "[pigeonlab] Node.js $minNode or later is required; you have $(node -v). Install the LTS version from https://nodejs.org/en/download"
  }

  # Never overwrite an existing folder.
  if (Test-Path -LiteralPath $dir) {
    if (Test-Path -LiteralPath (Join-Path $dir '.pigeonlab-install')) {
      throw "[pigeonlab] PigeonLab is already installed in $dir. To update it, run: node `"$dir\scripts\setup.mjs`" update"
    }
    throw "[pigeonlab] $dir already exists. Remove it, or set PIGEONLAB_DIR to another folder."
  }

  Say "Cloning $ref from $repo"
  git clone --quiet --branch $ref $repo $dir
  if ($LASTEXITCODE -ne 0) { throw "[pigeonlab] git clone failed (exit code $LASTEXITCODE)." }

  # --mark-installed records that this installer created the folder, so `uninstall` may remove it.
  $setupArgs = @('scripts/setup.mjs', 'install', '--mark-installed')
  if ($env:PIGEONLAB_NO_START -eq '1') { $setupArgs += '--no-start' }

  Push-Location -LiteralPath $dir
  try {
    node @setupArgs
    if ($LASTEXITCODE -ne 0) { throw "[pigeonlab] Setup failed (exit code $LASTEXITCODE)." }
  } finally {
    Pop-Location
  }
}

Install-PigeonLab
