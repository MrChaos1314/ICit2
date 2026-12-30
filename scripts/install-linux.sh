#!/usr/bin/env bash
set -euo pipefail
if [[ "${EUID}" -eq 0 ]]; then
  echo 'Run this installer as your regular desktop user, without sudo.' >&2
  exit 1
fi
source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
data_dir="${XDG_DATA_HOME:-$HOME/.local/share}"
if [[ "$data_dir" != /* ]]; then
  echo 'XDG_DATA_HOME must be an absolute path.' >&2
  exit 1
fi
app_dir="$data_dir/icit2"
if [[ ! -x "$source_dir/ICit2" || ! -f "$source_dir/resources/app.asar" ]]; then
  echo 'Extract the complete ICit2 archive before running install.sh.' >&2
  exit 1
fi
if [[ "$source_dir" != "$app_dir" ]]; then
  mkdir -p -- "$app_dir"
  cp -a -- "$source_dir/." "$app_dir/"
fi
mkdir -p -- "$data_dir/applications"
# Escape Desktop Entry strings and Exec's additional quoting layer.
desktop_escape() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//$'\n'/\\n}"
  value="${value//$'\r'/\\r}"
  value="${value//$'\t'/\\t}"
  printf '%s' "$value"
}
exec_escape() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  value="${value//\`/\\\`}"
  value="${value//\$/\\\$}"
  value="${value//%/%%}"
  desktop_escape "$value"
}
cat > "$data_dir/applications/ICit2.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=ICit2
Comment=Electronics component inventory with optional encryption
Exec="$(exec_escape "$app_dir/ICit2")"
Path=$(desktop_escape "$app_dir")
Icon=$(desktop_escape "$app_dir/icon.png")
Terminal=false
Categories=Utility;
StartupWMClass=ICit2
EOF
chmod 644 "$data_dir/applications/ICit2.desktop"
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$data_dir/applications"
fi
if command -v kbuildsycoca6 >/dev/null 2>&1; then kbuildsycoca6 --noincremental >/dev/null 2>&1 || true; fi
printf 'Installed ICit2 to %s\nOpen ICit2 from your application menu.\n' "$app_dir"
