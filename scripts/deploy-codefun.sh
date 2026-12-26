#!/usr/bin/env bash
set -euo pipefail

branch="${1:-}"
case "$branch" in
  main)
    app="codefun-main"
    service="codefun-main"
    port="3004"
    ;;
  test)
    app="codefun-test"
    service="codefun-test"
    port="3005"
    ;;
  *)
    echo "Usage: deploy-codefun.sh main|test" >&2
    exit 2
    ;;
esac

export PATH="$HOME/.local/node/bin:$HOME/.local/bin:$PATH"
export DELTASTORE_DIR="$HOME/data/$app/deltastore"

# g1..g9 are edited locally and tracked in the repository: mirror them into the
# live data volume on every deploy. g10+ and the saves stay untouched.
sync_repository_games() {
  local repo="$1"
  local live="${DELTASTORE_DIR:?DELTASTORE_DIR is required}"
  local id src dst
  for id in g1 g2 g3 g4 g5 g6 g7 g8 g9; do
    src="$repo/deltastore/store/games/$id"
    dst="$live/store/games/$id"
    if [ -d "$src" ]; then
      mkdir -p "$live/store/games"
      rsync -a --delete "$src/" "$dst/"
    else
      rm -rf "$dst"
    fi

    src="$repo/deltastore/store/i18n/$id"
    dst="$live/store/i18n/$id"
    if [ -d "$src" ]; then
      mkdir -p "$live/store/i18n"
      rsync -a --delete "$src/" "$dst/"
    else
      rm -rf "$dst"
    fi

    src="$repo/deltastore/store/publication/$id.json"
    dst="$live/store/publication/$id.json"
    if [ -f "$src" ]; then
      mkdir -p "$live/store/publication"
      cp -p "$src" "$dst"
    else
      rm -f "$dst"
    fi

    src="$repo/deltastore/snapshots/$id"
    dst="$live/snapshots/$id"
    if [ -d "$src" ]; then
      mkdir -p "$live/snapshots"
      rsync -a --delete "$src/" "$dst/"
    else
      rm -rf "$dst"
    fi
  done

  # Syncing g1..g9 can change the library assets seen by every game.
  if [ -d "$live/store/games" ]; then
    find "$live/store/games" -maxdepth 2 -name 'assets-catalog.json' -delete
    find "$live/store/games" -maxdepth 2 -name 'audio-catalog.json' -delete
  fi
}

exec 9>"/tmp/codefun-$app-deploy.lock"
flock 9

repo="$HOME/apps/$app"
echo "[deploy] $branch -> $service ($repo)"

git -C "$repo" fetch --prune origin "$branch"
git -C "$repo" checkout -B "$branch" "origin/$branch"
git -C "$repo" reset --hard "origin/$branch"
echo "[deploy] revision $(git -C "$repo" rev-parse --short HEAD)"

(
  cd "$repo"
  pnpm install --frozen-lockfile
  pnpm build
)

sync_repository_games "$repo"

sudo systemctl restart "$service"

for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null; then
    echo "[deploy] $branch ready"
    exit 0
  fi
  sleep 1
done

echo "[deploy] $branch health check failed" >&2
systemctl status "$service" --no-pager || true
sudo journalctl -u "$service" -n 30 --no-pager || true
exit 1
