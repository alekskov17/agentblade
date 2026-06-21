# ai_web_server_agent

Container-first bootstrap for a web-based agent platform inspired by `ai_manager`.

## Current state

This repository currently contains:

- product analysis and architecture documents;
- MVP, system and DB specifications;
- initial Docker-based service skeleton;
- bootstrap services for `web`, `api`, `worker`, and `sandbox-runner`.

## Run locally

1. Copy `.env.example` to `.env`
2. Run `docker compose up --build`
3. Open `http://localhost:3000`
4. Check API health at `http://localhost:4000/health`
5. Check sandbox health at `http://localhost:4010/health`

## Next implementation steps

- replace bootstrap servers with real framework apps;
- finish backend modules for auth, projects, chats, branches, runs;
- run Prisma generate and apply the first schema;
- add sandbox file and command execution contract;
- wire worker queue and streaming updates.
