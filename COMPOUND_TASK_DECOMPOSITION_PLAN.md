# Compound Task Decomposition Plan

## Goal

Add a decomposition layer above the current lane routing so mixed requests like:

- download + create file
- search in RAG + write report
- inspect logs + fix file + verify

do not get forced into one execution lane.

Target model:

1. `analyzer` detects whether the request is simple or compound
2. simple request -> current single-lane routing
3. compound request -> execution plan with ordered sub-tasks
4. each sub-task goes through its own lane
5. runtime aggregates results and produces the final answer

## Why

Current routing chooses one lane for the whole request. This fails when the request combines multiple operation families. Example:

- fetch article by URL
- create local file with its content

The router picks `file_action`, but the real job is `external_fetch -> file_write`.

## Execution Contract

Planner output must stay narrow and deterministic:

```json
{
  "strategy": "single_lane" | "decompose",
  "reason": "short explanation",
  "tasks": [
    {
      "id": "step1",
      "type": "external_fetch",
      "lane": "external_research",
      "goal": "Download article content",
      "input": { "url": "https://example.com" },
      "dependsOn": []
    }
  ]
}
```

## Step Types

Phase 1 allowed step types:

- `external_fetch`
- `project_search`
- `file_write`
- `file_update`
- `diagnostics_check`
- `general_task`

## Phase 1

Introduce safe detection without changing the whole executor:

- add a compound-task analyzer in `worker`
- detect multiple operation families in the latest user message
- if the task is compound, override narrow lane routing to `general`
- persist decomposition hints in audit/logging

Success criteria:

- mixed requests no longer get trapped in `file_action`
- audit explicitly shows compound detection
- existing simple requests continue using the current routing

## Phase 2

Add a real execution plan object:

- `strategy`
- `reason`
- `tasks[]`
- `dependsOn[]`

Store it in workflow state and run audit.

Success criteria:

- UI and logs show the generated sub-task plan
- runtime can inspect the plan without re-asking the model

## Phase 3

Add sequential sub-task executor:

- execute sub-tasks in order
- map each step to its lane
- pass step outputs forward as context
- stop on failure or clarification

Success criteria:

- `external_fetch -> file_write` works as two distinct steps
- failures are localized to the failing step

## Phase 4

Add resume/retry semantics:

- retry failed step without replaying completed steps
- persist completed step outputs
- expose progress in task/workflow UI

## Phase 5

Move planner from heuristics to model-assisted JSON generation:

- use a constrained schema
- keep allowed step types fixed
- reject invalid plans

## Non-Goals For Initial Rollout

- no unrestricted autonomous planning
- no parallel DAG executor yet
- no replacement of the current workflow engine
- no new product-level source of truth besides existing `Run` / `Task` / workflow state

## Current Status

- Phase 1 is implemented
- Phase 2 is implemented in heuristic form:
- runtime now stores `decompositionPlan`, `executionStrategy`, and `compoundTask` in workflow state/audit
- current planner is deterministic and heuristic-based, not model-generated yet
- Phase 3 is implemented in sequential form:
- runtime executes `decompositionPlan.tasks[]` step-by-step through `runProjectAgent()`
- step outputs are passed forward to dependent steps
- Phase 4 is implemented in workflow-state form:
- completed decomposition steps are saved into `decompositionExecution`
- repeated workflow execution can resume from saved successful steps and retry from the first unfinished/failed step
- Phase 5 is implemented in model-assisted form:
- runtime first tries to build a strict JSON decomposition plan with the model
- invalid model plans fall back to the deterministic heuristic planner
- validated model plans are persisted in `decompositionExecution.plan` for stable resume behavior
- later phases will extend the runtime incrementally instead of replacing it
