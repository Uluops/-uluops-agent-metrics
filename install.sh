#!/bin/bash
set -e

# Install @uluops/agent-metrics from the local source tree:
#   1. Build it
#   2. Install the CLI globally (npm install -g .)
#   3. Refresh the persistent hook copy at ~/.claude/tools/agent-metrics
#      (skipped when @uluops/setup has pinned the hook command to those files)
#
# Usage:
#   ./install.sh             Install / reinstall
#   ./install.sh --unlink    Remove the global CLI and hook copy (a pinned copy is kept)
#   ./install.sh --help

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOK_DIR="$HOME/.claude/tools/agent-metrics"

# @uluops/setup >= 0.24.0 runs the hook only if the copied files still hash to the
# value in its command; replacing or removing them would stop capture.
hook_is_pinned() {
  grep -qF 'agent-metrics-hook/1 pin=' "$HOME/.claude/settings.json" 2>/dev/null
}

case "$1" in
  --unlink)
    echo "→ Removing global CLI..."
    npm uninstall -g @uluops/agent-metrics 2>/dev/null || true
    if hook_is_pinned; then
      echo "✓ Removed the CLI."
      echo "⚠  Hook copy at $HOOK_DIR kept: ~/.claude/settings.json pins the hook"
      echo "   to those files, and removing them would stop capture (pin mismatch)."
      echo "   Run 'npx @uluops/setup --uninstall' to remove what setup installed."
      exit 0
    fi
    echo "→ Removing hook copy at $HOOK_DIR..."
    rm -rf "$HOOK_DIR"
    echo "✓ Removed. (settings.json hook entry left intact — edit manually.)"
    exit 0
    ;;
  --help|-h)
    cat <<'EOF'
Install @uluops/agent-metrics from the local source tree:
  1. Build it
  2. Install the CLI globally (npm install -g .)
  3. Refresh the persistent hook copy at ~/.claude/tools/agent-metrics
     (skipped when @uluops/setup has pinned the hook command to those files)

Usage:
  ./install.sh             Install / reinstall
  ./install.sh --unlink    Remove the global CLI and hook copy (a pinned copy is kept)
  ./install.sh --help
EOF
    exit 0
    ;;
esac

cd "$SCRIPT_DIR"

[ ! -f package.json ] && { echo "Error: run from agent-metrics directory."; exit 1; }

echo "→ Installing dependencies..."
npm install --silent

echo "→ Building..."
npm run build

echo "→ Installing global CLI..."
npm install -g . --silent

if hook_is_pinned; then
  echo ""
  echo "✓ Installed the @uluops/agent-metrics CLI from source."
  echo "⚠  Hook copy at $HOOK_DIR left unchanged: ~/.claude/settings.json pins the hook"
  echo "   to those files, and replacing them would stop capture (pin mismatch)."
  echo "   Run 'npx @uluops/setup' to manage and update the hook."
  exit 0
fi

echo "→ Refreshing hook copy at $HOOK_DIR..."
rm -rf "$HOOK_DIR"
mkdir -p "$HOOK_DIR"
cp -r dist "$HOOK_DIR/"
cp package.json "$HOOK_DIR/"

INSTALLED_VERSION=$(node -p "require('$HOOK_DIR/package.json').version")
GLOBAL_VERSION=$(agent-metrics --version 2>/dev/null || echo "?")

echo ""
echo "✓ Installed @uluops/agent-metrics v$INSTALLED_VERSION"
echo "  Global CLI:   $(which agent-metrics)  (reports v$GLOBAL_VERSION)"
echo "  Hook script:  $HOOK_DIR/dist/hook.js"
echo ""
if [ "$INSTALLED_VERSION" != "$GLOBAL_VERSION" ]; then
  echo "⚠  Global CLI version differs from hook copy. Check 'which -a agent-metrics' for shadowed installs."
fi
