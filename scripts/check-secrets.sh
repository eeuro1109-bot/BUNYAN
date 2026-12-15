#!/bin/sh
set -eu
cd "$(git rev-parse --show-toplevel)"
# Block force-added private files, even without a recognizable token.
blocked=$(git ls-files --cached --ignored --exclude-from=.gitignore)
if [ -n "$blocked" ]; then
  echo "Ignored files in the Git index. Inspect git ls-files -ci --exclude-from=.gitignore locally." >&2
  exit 1
fi
scanner=gitleaks
if [ -x .tools/gitleaks ]; then scanner=./.tools/gitleaks; fi
"$scanner" git --no-banner --redact --ignore-gitleaks-allow --pre-commit --staged .
if [ "${1:-}" != "--staged" ] && git rev-parse --verify HEAD >/dev/null 2>&1; then
  "$scanner" git --no-banner --redact --ignore-gitleaks-allow --log-opts=--all .
fi
