#!/bin/sh
set -eu
cd "$(git rev-parse --show-toplevel)"
if [ "$(uname -sm)" != "Linux x86_64" ]; then
  echo "Install Gitleaks 8.30.1 for your platform on PATH." >&2
  exit 1
fi
# Digest from the official release asset metadata. Update both together.
version=8.30.1
digest=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
tmp=$(mktemp -d)
trap 'rm -f "$tmp/archive" "$tmp/gitleaks"; rmdir "$tmp"' EXIT
curl --proto '=https' --proto-redir '=https' -fsSL \
  "https://github.com/gitleaks/gitleaks/releases/download/v$version/gitleaks_${version}_linux_x64.tar.gz" \
  -o "$tmp/archive"
echo "$digest  $tmp/archive" | sha256sum -c -
tar -xzf "$tmp/archive" -C "$tmp" gitleaks
mkdir -p .tools
install -m 755 "$tmp/gitleaks" .tools/gitleaks
