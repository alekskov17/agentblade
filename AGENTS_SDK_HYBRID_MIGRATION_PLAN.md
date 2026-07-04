# Agents SDK Hybrid Migration Plan

## Goal

Move the project to a hybrid execution model:

- project workflow stays as a routing layer
- agent/runtime executes most task lanes
- deterministic deployment and diagnostics flows stay in the current workflow engine for now

Target model:

1. `workflow` decides the lane
2. `worker` dispatches execution by lane
3. `Agents SDK` handles agentic lanes
4. current workflow runtime remains for deterministic business-process lanes

## Target Lanes

- `project_knowledge`
- `external_research`
- `file_action`
- `general`
- `deployment`
- `diagnostics`
- `clarification`

Execution ownership:

- `project_knowledge` -> Agents SDK
- `external_research` -> Agents SDK
- `file_action` -> Agents SDK
- `general` -> Agents SDK
- `deployment` -> current workflow runtime
- `diagnostics` -> current workflow runtime
- `clarification` -> blocked/clarification response

## Phase 1. Introduce Agents SDK Runtime

Create a dedicated adapter in `worker`:

- `worker/agents-sdk-runtime.js`

Responsibilities:

- build agent config from `run + project + lane + messages`
- attach MCP servers
- run agent via Agents SDK
- normalize result into current platform format

Public entrypoint:

```js
runProjectAgent({
  run,
  project,
  lane,
  messages,
})
```

Normalized result contract:

```js
{
  ok: true,
  lane: "file_action",
  finalText: "...",
  artifactPaths: [],
  usedSources: [],
  usedTools: [],
  blockedReason: "",
  rawSdkResult: {}
}
```

## Phase 2. Install and Wire SDK

In `worker` add OpenAI Agents SDK for JavaScript.

First integration scope:

- keep existing worker queue and run lifecycle
- do not replace the whole worker
- add SDK as a new execution backend

Use SDK features:

- `Runner`
- MCP server integration
- sessions/state
- tracing hooks

## Phase 3. MCP Mapping

Expose existing project tools to Agents SDK.

Required MCP integrations:

- `filesystem` via stdio MCP
- `system-rag` via streamable HTTP MCP
- `system-browser` or web-search-capable tool path
- optional project-specific MCP adapters

Important rule:

- reuse current project MCP definitions from `projectMemory.preferencesJson`
- do not duplicate tool registry in a second config source

## Phase 4. Lane Dispatcher in Worker

Add a dispatcher in `worker` after routing decision is known.

Pseudo-flow:

```text
if lane in [deployment, diagnostics]:
  use legacy workflow execution
else if lane in [project_knowledge, external_research, file_action, general]:
  use Agents SDK runtime
else if lane == clarification:
  return blocked clarification response
else:
  fallback to current execution path
```

Suggested module:

- `worker/lane-dispatcher.js`

## Phase 5. Implement First SDK Lanes

### 5.1 `file_action`

Requirements:

- must use filesystem tool for create/update/save requests
- final response must include written path
- if file path or content is missing, return clarification

Success criteria:

- "create file" really writes file
- "update file" really modifies file
- no fake "saved" replies without tool execution

### 5.2 `project_knowledge`

Requirements:

- RAG-first behavior
- fallback to external research only when RAG is insufficient
- final response marks that project data was used

Success criteria:

- project questions go through RAG
- response contains project-grounded context

## Phase 6. Implement Second SDK Lanes

### 6.1 `external_research`

Requirements:

- web-first behavior
- supports current/public information questions
- final response marks that external information was used

### 6.2 `general`

Requirements:

- normal assistant lane
- may choose tools as needed
- should stay compact and practical

## Phase 7. Shared State Contract

Standardize handoff data between workflow routing and agent execution.

Required state fields:

- `routeKey`
- `routeReasoning`
- `taskStage`
- `expectedAction`
- `artifactPaths`
- `usedTools`
- `usedSources`
- `needsClarification`
- `clarificationQuestion`
- `executionBackend`

Purpose:

- workflow UI sees chosen lane
- worker dispatches correctly
- logs remain interpretable

## Phase 8. Logging and Tracing

Keep current `prompt_logs`, but add agent execution metadata.

Track:

- routing decision
- selected execution backend
- lane
- tool calls
- tool results summary
- final response
- blocked/failure reason

Suggested addition later:

- `run_traces` or `agent_traces` table for structured execution traces

## Phase 9. Feature Flags

Implemented flags:

- `AGENT_EXECUTION_BACKEND`
- `USE_SDK_FOR_PROJECT_KNOWLEDGE`
- `USE_SDK_FOR_EXTERNAL_RESEARCH`
- `USE_SDK_FOR_FILE_ACTION`
- `USE_SDK_FOR_GENERAL`

Current rollout state:

- `project_knowledge` -> enabled
- `external_research` -> enabled
- `file_action` -> enabled
- `general` -> enabled
- `deployment` -> legacy
- `diagnostics` -> legacy
- `clarification` -> blocked

## Phase 10. Cleanup After Rollout

Status: in progress

Goals:

- remove duplicated hybrid-dispatch code paths where possible
- keep one normalization path for `laneDispatch`
- keep one normalization path for `sdkResult -> runtime result`
- preserve legacy deterministic execution only for `deployment` and `diagnostics`

Completed cleanup:

- unified lane dispatch resolution helper in `worker`
- unified SDK message normalization helper in `worker`
- unified SDK execution result normalization helper in `worker`
- added structured run audit blocks:
  - `LANE_DISPATCH`
  - `AGENTS_SDK_EXECUTION`

Remaining cleanup:

- reduce old `mcp_planner` path so it is only used by legacy lanes
- move hybrid execution helpers out of `worker.js` into dedicated module if code continues to grow
- decide whether `generateAssistantReply` should remain as a legacy-only path name or be renamed to reflect mixed execution
- optionally add structured persistence for execution traces instead of storing everything in audit text

Roll out lane by lane.

Suggested env flags:

```text
AGENT_EXECUTION_BACKEND=legacy|hybrid|sdk
USE_SDK_FOR_PROJECT_KNOWLEDGE=true
USE_SDK_FOR_EXTERNAL_RESEARCH=true
USE_SDK_FOR_FILE_ACTION=true
USE_SDK_FOR_GENERAL=true
```

Rules:

- default to `hybrid`
- enable one lane at a time
- keep fast rollback path

## Phase 10. PoC Order

### PoC 1

Scope:

- routing workflow
- lane dispatcher
- `file_action`
- `project_knowledge`

Acceptance:

- create file works through SDK lane
- project question works through RAG lane
- run lifecycle and message posting still work

### PoC 2

Scope:

- `external_research`
- `general`

Acceptance:

- current/public questions use external info flow
- mixed tasks like "find and save" work end-to-end

## Phase 11. Keep Legacy Deterministic Flows

Do not migrate yet:

- Portainer/deployment nodes
- diagnostics/repair approval flows
- wait/poll flows
- long-running deterministic business-process steps

Reason:

- these flows are business-process orchestration, not just agent reasoning

## Concrete Implementation Sequence

1. Add Agents SDK dependency in `worker`
2. Create `worker/agents-sdk-runtime.js`
3. Create `worker/lane-dispatcher.js`
4. Add MCP adapter mapping for SDK runtime
5. Add feature flags
6. Route `file_action` to SDK runtime
7. Route `project_knowledge` to SDK runtime
8. Add logging fields for lane/backend/tool summary
9. Test end-to-end manually
10. Route `external_research`
11. Route `general`
12. Review whether old `planner -> tool -> main_agent` path can be retired for migrated lanes

## Files Likely To Change First

- `worker/package.json`
- `worker/worker.js`
- `worker/mcp-runtime.js`
- `worker/workflow-reply-runner.js`
- `worker/agents-sdk-runtime.js` new
- `worker/lane-dispatcher.js` new
- `api/src/task-workflows/task-workflows.service.ts`
- `api/src/prompt-logs/*` if trace metadata is expanded

## Main Risks

- duplicated orchestration between SDK and current worker
- inconsistent task state updates
- tool result shape mismatch
- partial migration causing confusing logs

## Risk Controls

- single adapter layer for SDK results
- strict lane dispatcher
- feature flags
- lane-by-lane rollout
- keep legacy fallback until each lane is proven stable

## Definition of Done For Migration Start

The migration can be considered successfully started when:

1. routing workflow is active
2. lane dispatcher works
3. `file_action` lane runs through Agents SDK
4. `project_knowledge` lane runs through Agents SDK
5. logs clearly show which backend and lane handled the run
