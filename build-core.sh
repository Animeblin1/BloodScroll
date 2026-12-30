#!/usr/bin/env bash
# Pinned Linux toolchain for both native shells. No system Blood install required.
set -euo pipefail
cd "$(dirname "$0")"
tools=$(mktemp -d)
trap 'rm -rf "$tools"' EXIT
if ! command -v wasm-ld >/dev/null || ! command -v clang >/dev/null; then
  if [[ ${GITHUB_ACTIONS:-} != true ]]; then echo 'Install clang and lld first.' >&2; exit 1; fi
  sudo apt-get update -qq
  sudo apt-get install -y --no-install-recommends clang lld
fi
curl -fsSL --retry 3 https://github.com/anomalyco/blood/releases/download/v0.0.27/blood-0.0.27-linux-x86_64.tar.gz -o "$tools/toolchain.tar.gz"
echo "cf8ed8424b7a6bf28425c3464ba9f4d4c005bd0a3c424a14df612ece0e28878a  $tools/toolchain.tar.gz" | sha256sum --check
tar -xzf "$tools/toolchain.tar.gz" -C "$tools"
compiler=$(find "$tools" -type f -name blood -print -quit)
"$compiler" --version
export BLOOD_JOBS=2
(
  cd core
  "$compiler" check feed.blood
  "$compiler" check viewer.blood
  "$compiler" build scroll --emit cdylib --target wasm32-unknown-unknown -o feed.wasm
)
node core/pack.cjs
node --test tests/*.test.cjs
