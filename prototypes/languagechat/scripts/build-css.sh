#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

TAILWIND_VERSION=4.3.3
DAISYUI_VERSION=5.7.50

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) platform=macos-arm64 ;;
  Darwin-x86_64) platform=macos-x64 ;;
  Linux-aarch64) platform=linux-arm64 ;;
  Linux-x86_64) platform=linux-x64 ;;
  *) echo "Unsupported platform for standalone Tailwind." >&2; exit 1 ;;
esac

mkdir -p target
tailwind="target/tailwindcss-$TAILWIND_VERSION-$platform"
daisyui="target/daisyui-$DAISYUI_VERSION.mjs"

download() {
  local url="$1" destination="$2"
  if [[ ! -s "$destination" ]]; then
    curl --fail --location --silent --show-error --retry 3 "$url" -o "$destination.part"
    mv "$destination.part" "$destination"
  fi
}

download "https://github.com/tailwindlabs/tailwindcss/releases/download/v$TAILWIND_VERSION/tailwindcss-$platform" "$tailwind"
download "https://github.com/saadeghi/daisyui/releases/download/v$DAISYUI_VERSION/daisyui.mjs" "$daisyui"
chmod +x "$tailwind"

"./$tailwind" -i ./styles.css -o ./target/chat.css --minify
