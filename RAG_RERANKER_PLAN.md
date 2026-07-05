# RAG Reranker Plan

## Goal

Add a configurable second-stage ranking pipeline after vector retrieval:

- similarity threshold
- heuristic filter/ranking
- model-based reranker

## Phase 1

Separate current post-processing config into independent stages:

- `similarityThresholdEnabled`
- `heuristicEnabled`
- `rerankerEnabled`
- `topKBefore`
- `topKAfter`
- `similarityThreshold`
- `rerankerTopN`
- `rerankerMinScore`

Status:

- DTO updated
- project settings persistence updated
- project settings UI updated
- logs/meta updated

## Phase 2

Add `api/src/rag/reranker.service.ts` with provider abstraction:

- `rerank(query, candidates, options)`
- provider config
- timeout/fallback handling

## Phase 3

Integrate reranker stage into `api/src/rag/rag.service.ts`:

1. vector retrieval
2. threshold filter
3. heuristic prefilter
4. trim to reranker input set
5. reranker model
6. reranker score filter
7. dedupe
8. final top-K

## Phase 4

Add provider/model config for reranker:

- provider
- model
- optional dedicated credentials
- timeout

## Phase 5

Expand logging and log UI:

- stage counts
- per-item distance
- heuristic score
- reranker score
- drop stage

## Phase 6

Add comparison modes for evaluation:

- raw
- threshold
- threshold + heuristic
- threshold + heuristic + reranker

## Phase 7

Run real-query evaluation on project-specific examples:

- short queries
- file/path queries
- symbol queries
- ambiguous queries like `gemini`
