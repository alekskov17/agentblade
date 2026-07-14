#!/bin/sh
set -eu

DATABASE_HOST="${DATABASE_HOST:-postgres}"
DATABASE_PORT="${DATABASE_PORT:-5432}"
DATABASE_WAIT_TIMEOUT="${DATABASE_WAIT_TIMEOUT:-120}"
elapsed=0

echo "Waiting for PostgreSQL at ${DATABASE_HOST}:${DATABASE_PORT}..."
until node -e '
  const net = require("net");
  const socket = net.createConnection(
    { host: process.argv[1], port: Number(process.argv[2]) },
    () => { socket.end(); process.exit(0); },
  );
  socket.setTimeout(1000);
  socket.on("timeout", () => { socket.destroy(); process.exit(1); });
  socket.on("error", () => process.exit(1));
' "$DATABASE_HOST" "$DATABASE_PORT"; do
  if [ "$elapsed" -ge "$DATABASE_WAIT_TIMEOUT" ]; then
    echo "PostgreSQL did not become available within ${DATABASE_WAIT_TIMEOUT}s" >&2
    exit 1
  fi
  sleep 2
  elapsed=$((elapsed + 2))
done

echo "Applying Prisma schema..."
npm run prisma:push

exec node dist/main.js
