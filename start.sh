#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
if [[ "${EUID}" -eq 0 ]]; then
  echo 'Launch ICit2 as your regular desktop user, not as root.' >&2
  exit 1
fi
if [[ -x release/ICit2-linux-x64/ICit2 ]]; then
  exec release/ICit2-linux-x64/ICit2 "$@"
fi
if [[ ! -x node_modules/electron/dist/electron ]]; then
  echo 'Install Node.js 22.13+ and run npm ci, then npm run build first.' >&2
  exit 1
fi
if [[ ! -f dist/index.html ]]; then npm run build; fi
exec node_modules/electron/dist/electron . "$@"
