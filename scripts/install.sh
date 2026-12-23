#!/usr/bin/env bash
# PigeonLab installer for macOS and Linux (FR-INS-1, FR-INS-2).
#
#   curl -fsSL https://raw.githubusercontent.com/CodeNerd-Utkarsh/pigeonlab/main/scripts/install.sh | bash
#
# Settings (environment variables):
#   PIGEONLAB_DIR       where to install (default: ~/pigeonlab)
#   PIGEONLAB_REF       branch or tag to install (default: main)
#   PIGEONLAB_REPO      git URL or path to clone from (default: the GitHub repo)
#   PIGEONLAB_NO_START  set to 1 to install without starting
#
# Everything runs inside main(), so a partly downloaded script does nothing.

set -euo pipefail

main() {
  local repo="${PIGEONLAB_REPO:-https://github.com/CodeNerd-Utkarsh/pigeonlab.git}"
  local ref="${PIGEONLAB_REF:-main}"
  local dir="${PIGEONLAB_DIR:-$HOME/pigeonlab}"
  local min_node=22
  local os
  os="$(uname -s)"

  say() { printf '[pigeonlab] %s\n' "$1"; }
  die() {
    printf '[pigeonlab] %s\n' "$1" >&2
    exit 1
  }

  say "Installing PigeonLab into $dir"

  # Prerequisites. We never install them for you (FR-INS-2).
  if ! command -v git >/dev/null 2>&1; then
    if [ "$os" = "Darwin" ]; then
      die "git is required. Install it with: xcode-select --install (or see https://git-scm.com/download/mac)"
    fi
    die "git is required. Install it with your package manager (see https://git-scm.com/download/linux)"
  fi

  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    die "Node.js $min_node or later (with npm) is required. Install the LTS version from https://nodejs.org/en/download"
  fi

  local node_major
  node_major="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "$node_major" -lt "$min_node" ]; then
    die "Node.js $min_node or later is required; you have $(node -v). Install the LTS version from https://nodejs.org/en/download"
  fi

  # Never overwrite an existing folder.
  if [ -e "$dir" ]; then
    if [ -f "$dir/.pigeonlab-install" ]; then
      die "PigeonLab is already installed in $dir. To update it, run: node \"$dir/scripts/setup.mjs\" update"
    fi
    die "$dir already exists. Remove it, or set PIGEONLAB_DIR to another folder."
  fi

  say "Cloning $ref from $repo"
  git clone --quiet --branch "$ref" "$repo" "$dir"

  # --mark-installed records that this installer created the folder, so `uninstall` may remove it.
  cd "$dir"
  if [ "${PIGEONLAB_NO_START:-}" = "1" ]; then
    node scripts/setup.mjs install --mark-installed --no-start
  else
    exec node scripts/setup.mjs install --mark-installed
  fi
}

main "$@"
