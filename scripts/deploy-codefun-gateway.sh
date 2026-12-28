#!/usr/bin/env bash
set -euo pipefail

case "${SSH_ORIGINAL_COMMAND:-}" in
  "deploy main")
    exec "$HOME/deploy-codefun.sh" main
    ;;
  *)
    echo "invalid deploy command" >&2
    exit 2
    ;;
esac
