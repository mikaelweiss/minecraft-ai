#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:?usage: release.sh <version, e.g. 1.1.0>}"
cd "$(dirname "$0")/.."

if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Use a version like 1.1.0." >&2
  exit 1
fi
if [ "$(git branch --show-current)" != "main" ]; then
  echo "Release from main." >&2
  exit 1
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "Commit or stash your changes first." >&2
  exit 1
fi

sed -i '' -E "s/^(  \"version\": )\"[^\"]*\"/\1\"$VERSION\"/" package.json
git commit -q -m "chore: release v$VERSION" package.json
git tag "v$VERSION"
git push origin main "v$VERSION"
