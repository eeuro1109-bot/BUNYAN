#!/bin/sh
# Exercise the actual commit guard in a disposable repository, not the user's index.
set -eu
root=$(git rev-parse --show-toplevel)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
if [ -x "$root/.tools/gitleaks" ]; then export PATH="$root/.tools:$PATH"; fi
unset $(git rev-parse --local-env-vars)
cp "$root/.gitignore" "$root/.gitleaks.toml" "$tmp/"
cd "$tmp"
git init -q
guard() { sh "$root/scripts/check-secrets.sh" --staged; }
expect_block() {
  if output=$(guard 2>&1); then
    echo "Guard allowed forbidden fixture" >&2
    exit 1
  fi
  case "$output" in
    *"$1"*) ;;
    *) echo "Unexpected reason for rejecting fixture" >&2; exit 1 ;;
  esac
}
echo 'safe' > sample.txt
git add sample.txt
guard
echo 'BUNYAN_ENV=test' > .env.local
git add -f .env.local
expect_block 'Ignored files in the Git index'
git update-index --force-remove .env.local
printf 'token = "ghp_%036d"\n' 123456789 > sample.txt
git add sample.txt
expect_block 'leaks found:'
echo 'Secret guard passed clean, force-added and synthetic token cases.'
