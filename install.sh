#!/bin/sh
set -eu

install_release() {
  url=https://github.com/mikaelweiss/minecraft-ai/releases/latest/download
  dir=$(mktemp -d "${TMPDIR:-/tmp}/mcai.XXXXXXXX")
  trap 'rm -r "$dir"' EXIT
  echo "Downloading the latest mcai release..."
  curl -fsSL --retry 2 "$url/mcai.tar.gz" -o "$dir/mcai.tar.gz"
  expected=$(curl -fsSL --retry 2 "$url/mcai.tar.gz.sha256")
  actual=$(openssl dgst -sha256 -r "$dir/mcai.tar.gz" | cut -d ' ' -f 1)
  if [ "$actual" != "${expected%% *}" ]; then
    echo "Release checksum mismatch. Please retry." >&2
    exit 1
  fi
  tar -xzf "$dir/mcai.tar.gz" -C "$dir"
  if [ "$#" -eq 0 ] && [ -t 1 ]; then
    sh "$dir/install.sh" </dev/tty
  else
    sh "$dir/install.sh" "$@" </dev/null
  fi
}

case "$0" in
  */install.sh|install.sh) root=$(dirname "$0") ;;
  *) install_release "$@"; exit 0 ;;
esac
entry="$root/scripts/install.ts"
if [ "${1:-}" = "--mod-runtime" ]; then
  entry="$root/mod/runtime.ts"
  shift
fi
if command -v bun >/dev/null 2>&1; then
  exec bun "$entry" "$@"
fi

version=1.4.4
bin="$HOME/.mcai/bun-$version"
if [ ! -x "$bin" ]; then
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) target=darwin-aarch64; hash='zW/hxwc8sJAILGwB5eTC4i48ouGXf0V4lrxmEOk3JIE6JkYVW1TZh1E2pIempqsezgW1sckTIIDudFON8bJ2Mw==' ;;
    Darwin-x86_64) target=darwin-x64; hash='oKGcxLsvh4oHjAo28nPm8c/xN0o/OmGyj1IHYc94vprkWsW2hNg2keEZt5f40cI5Hvu4jDlSRTR0UNpv1UIAxw==' ;;
    Linux-aarch64) target=linux-aarch64; hash='ZTVtpf9zmHSBVPX1sBwe5agGb/rN34yPGg/Hby8e2Ax2uCUA2URZKlZH7qLntK7qaFJCMXh9v0GWNYN2zINz1w==' ;;
    Linux-x86_64) target=linux-x64; hash='CHbbkmHVM28T1GFq+6GL4Ao4ujwwYwj1CxFFwEFzLanPfNsId9AhbIP0Q4reWuWBkGimUkoQygrK7Rgjtj3vog==' ;;
    *) echo "Install Bun for this platform and rerun the installer." >&2; exit 1 ;;
  esac
  echo "Downloading Bun $version for $target..."
  mkdir -p "$HOME/.mcai"
  archive=$(mktemp "$HOME/.mcai/bun.XXXXXX")
  trap 'unlink "$archive"' EXIT
  curl -fsSL "https://registry.npmjs.org/@oven/bun-$target/-/bun-$target-$version.tgz" -o "$archive"
  if [ "$(openssl dgst -sha512 -binary "$archive" | openssl base64 -A)" != "$hash" ]; then
    echo "Bun checksum mismatch" >&2
    exit 1
  fi
  tar -xOf "$archive" package/bin/bun > "$archive.bin"
  chmod 755 "$archive.bin"
  mv "$archive.bin" "$bin"
  unlink "$archive"
  trap - EXIT
fi
exec "$bin" "$entry" "$@"
