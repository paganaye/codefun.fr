#!/usr/bin/env bash
set -euo pipefail

branch="${1:-}"
case "$branch" in
  main)
    app="codefun-main"
    service="codefun-main"
    port="3004"
    ;;
  *)
    echo "Usage: deploy-codefun.sh main" >&2
    exit 2
    ;;
esac

export PATH="$HOME/.local/node/bin:$HOME/.local/bin:$PATH"
export DELTASTORE_DIR="$HOME/data/$app/deltastore"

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
