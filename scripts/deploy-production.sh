#!/bin/sh
set -eu

: "${IMAGE:?IMAGE must contain the immutable production image reference}"

SERVICES="agent_api agent_worker agent_web agent_sandbox-runner agent_browser-mcp"
UPDATED_SERVICES=""

rollback() {
  echo "Deployment failed. Rolling updated services back..." >&2
  for service in $UPDATED_SERVICES; do
    docker service rollback --detach=true "$service" || true
  done
}

for service in $SERVICES; do
  echo "Updating $service to $IMAGE"
  if ! docker service update \
    --detach=false \
    --with-registry-auth \
    --update-order start-first \
    --image "$IMAGE" \
    "$service"; then
    rollback
    exit 1
  fi
  UPDATED_SERVICES="$UPDATED_SERVICES $service"
done

if ! curl --fail --silent --show-error --retry 12 --retry-delay 5 \
  https://agent.agentblade.ru/api/health; then
  rollback
  exit 1
fi

echo
echo "Production deployment completed: $IMAGE"
