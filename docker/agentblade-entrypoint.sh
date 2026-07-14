#!/bin/sh
set -eu

role="${1:-${SERVICE_ROLE:-web}}"
if [ "$#" -gt 0 ]; then
  shift
fi

case "$role" in
  web)
    cd /opt/agentblade/web
    exec node server.js "$@"
    ;;
  api)
    cd /opt/agentblade/api
    exec ./docker-entrypoint.production.sh "$@"
    ;;
  worker)
    cd /opt/agentblade/worker
    exec node worker.js "$@"
    ;;
  sandbox|sandbox-runner)
    cd /opt/agentblade/sandbox
    exec node server.js "$@"
    ;;
  browser|browser-mcp)
    cd /opt/agentblade/browser-mcp
    exec node server.js "$@"
    ;;
  *)
    echo "Unknown AgentBlade role: $role" >&2
    echo "Available roles: web, api, worker, sandbox, browser-mcp" >&2
    exit 64
    ;;
esac
