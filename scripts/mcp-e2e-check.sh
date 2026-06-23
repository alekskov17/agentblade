#!/bin/zsh
set -euo pipefail

API="${API_BASE_URL:-http://127.0.0.1:4000/api}"
PROJECT_ID="${1:-c4cbc641-766f-4eb5-9be0-fbf1a65e98ed}"

CHAT=$(curl -sS -X POST -H "Content-Type: application/json" -d "{\"projectId\":\"$PROJECT_ID\",\"title\":\"MCP E2E $(date +%s)\"}" "$API/chats")
CHAT_ID=$(printf "%s" "$CHAT" | jq -r .id)

BRANCH=$(curl -sS -X POST -H "Content-Type: application/json" -d "{\"chatId\":\"$CHAT_ID\",\"title\":\"Main\"}" "$API/branches")
BRANCH_ID=$(printf "%s" "$BRANCH" | jq -r .id)

curl -sS -X POST -H "Content-Type: application/json" -d "{\"branchId\":\"$BRANCH_ID\",\"role\":\"user\",\"contentText\":\"Используй MCP filesystem tool, чтобы прочитать файл package.json из текущего рабочего каталога /app и кратко перечислить зависимости проекта. Если MCP недоступен, явно скажи об этом.\"}" "$API/messages" > /tmp/mcp_e2e_msg.json

RUN=$(curl -sS -X POST -H "Content-Type: application/json" -d "{\"projectId\":\"$PROJECT_ID\",\"chatId\":\"$CHAT_ID\",\"branchId\":\"$BRANCH_ID\"}" "$API/runs")
RUN_ID=$(printf "%s" "$RUN" | jq -r .id)

echo "CHAT_ID=$CHAT_ID"
echo "BRANCH_ID=$BRANCH_ID"
echo "RUN_ID=$RUN_ID"

for i in {1..90}; do
  STATE=$(curl -sS "$API/runs/$RUN_ID")
  STATUS=$(printf "%s" "$STATE" | jq -r .status)
  PHASE=$(printf "%s" "$STATE" | jq -r .workerPhase)
  echo "poll=$i status=$STATUS phase=$PHASE"
  if [[ "$STATUS" == "completed" || "$STATUS" == "failed" || "$STATUS" == "paused" ]]; then
    printf "%s" "$STATE" > /tmp/mcp_e2e_run.json
    break
  fi
  sleep 2
done

MESSAGES=$(curl -sS "$API/messages?branchId=$BRANCH_ID")
printf "%s" "$MESSAGES" > /tmp/mcp_e2e_messages.json

LAST_ASSISTANT=$(printf "%s" "$MESSAGES" | jq -r '.items | map(select(.role=="assistant")) | last | .contentText')

echo "---LAST_ASSISTANT---"
printf "%s\n" "$LAST_ASSISTANT"
echo "---RUN_AUDIT---"
jq -r '{status, workerPhase, taskStateAuditText, taskStepAuditText, taskAuditSource, errorText}' /tmp/mcp_e2e_run.json
