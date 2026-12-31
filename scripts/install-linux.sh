#!/usr/bin/env bash
set -euo pipefail
if [[ "${EUID}" -eq 0 ]]; then
  echo 'Run this installer as your regular desktop user, without sudo.' >&2
  exit 1
fi
source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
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
write_launcher() {
  local target="$1" app_dir="$2" executable="$3" icon="$4"
  cat > "$target" <<EOF
[Desktop Entry]
Type=Application
Name=ICit2
Comment=Electronics component inventory with optional encryption
Exec="$(exec_escape "$executable")"
Path=$(desktop_escape "$app_dir")
Icon=$(desktop_escape "$icon")
Terminal=false
Categories=Utility;
StartupWMClass=ICit2
EOF
}

if [[ "${1:-}" == --source-shortcut ]]; then
  project="$(cd -- "$source_dir/.." && pwd)"
  if [[ ! -x "$project/start.sh" || ! -f "$project/public/icon.png" ]]; then
    echo 'Run npm run shortcut in the ICit2 source checkout.' >&2
    exit 1
  fi
  write_launcher "$project/ICit2.desktop" "$project" "$project/start.sh" "$project/public/icon.png"
  chmod 755 "$project/ICit2.desktop"
  printf 'Created %s/ICit2.desktop\n' "$project"
  exit 0
fi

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
write_launcher "$data_dir/applications/ICit2.desktop" "$app_dir" "$app_dir/ICit2" "$app_dir/icon.png"
chmod 644 "$data_dir/applications/ICit2.desktop"
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$data_dir/applications"
fi
if command -v kbuildsycoca6 >/dev/null 2>&1; then kbuildsycoca6 --noincremental >/dev/null 2>&1 || true; fi
printf 'Installed ICit2 to %s\nOpen ICit2 from your application menu.\n' "$app_dir"
