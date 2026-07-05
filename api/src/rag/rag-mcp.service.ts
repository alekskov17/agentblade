import { Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { RagService } from './rag.service';

@Injectable()
export class RagMcpService {
  constructor(private readonly ragService: RagService) {}

  async createTransportSession() {
    const server = this.buildServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    await server.connect(transport);
    return { server, transport };
  }

  private buildServer() {
    const server = new McpServer({
      name: 'system-rag',
      version: '0.1.0',
    });

    server.registerTool(
      'rag_search',
      {
        title: 'RAG Search',
        description:
          'Semantic search over indexed project files using vector similarity. '
          + 'Returns the most relevant chunks of code or documentation from the project knowledge base. '
          + 'Use this when you need to find relevant code, documentation, or context from the project workspace '
          + 'that is not already in the current conversation. '
          + 'Prefer specific, focused queries over generic ones for best results.',
        annotations: { readOnlyHint: true, idempotentHint: true },
        inputSchema: {
          projectId: z.string().describe('Project UUID to search within.'),
          runId: z
            .string()
            .optional()
            .describe('Internal runtime context. Optional run UUID for audit linking.'),
          branchId: z
            .string()
            .optional()
            .describe('Internal runtime context. Optional branch UUID for audit linking.'),
          chatId: z
            .string()
            .optional()
            .describe('Internal runtime context. Optional chat UUID for audit linking.'),
          query: z
            .string()
            .min(1)
            .max(500)
            .describe(
              'Natural language search query. Be specific — e.g. "authentication middleware JWT" '
              + 'rather than "auth". The query is embedded and matched against indexed file chunks.',
            ),
          limit: z
            .number()
            .int()
            .min(1)
            .max(20)
            .optional()
            .describe('Number of results to return (default: 5, max: 20).'),
          topKBefore: z
            .number()
            .int()
            .min(1)
            .max(100)
            .optional()
            .describe('How many raw vector candidates to fetch before filtering/reranking.'),
          topKAfter: z
            .number()
            .int()
            .min(1)
            .max(20)
            .optional()
            .describe('How many results to keep after filtering/reranking.'),
          similarityThreshold: z
            .number()
            .min(0)
            .max(2)
            .optional()
            .describe('Maximum vector distance allowed. Lower is stricter.'),
          similarityThresholdEnabled: z
            .boolean()
            .optional()
            .describe('Whether the vector-distance threshold stage should be applied.'),
          heuristicEnabled: z
            .boolean()
            .optional()
            .describe('Whether heuristic reranking/filtering should be applied after retrieval.'),
          rerankerEnabled: z
            .boolean()
            .optional()
            .describe('Reserved for a model-based reranker stage after heuristic filtering.'),
          rerankerTopN: z
            .number()
            .int()
            .min(1)
            .max(100)
            .optional()
            .describe('How many candidates should be passed into the reranker stage.'),
          rerankerMinScore: z
            .number()
            .min(0)
            .max(1)
            .optional()
            .describe('Minimum reranker score to keep a result after reranking.'),
        },
      },
      async ({
        projectId,
        runId,
        branchId,
        chatId,
        query,
        limit,
        topKBefore,
        topKAfter,
        similarityThreshold,
        similarityThresholdEnabled,
        heuristicEnabled,
        rerankerEnabled,
        rerankerTopN,
        rerankerMinScore,
      }) => {
        const result = await this.ragService.search({
          projectId,
          runId,
          branchId,
          chatId,
          query,
          limit: limit ?? 5,
          topKBefore,
          topKAfter,
          similarityThreshold,
          similarityThresholdEnabled,
          heuristicEnabled,
          rerankerEnabled,
          rerankerTopN,
          rerankerMinScore,
        });

        const sources = result.items.map((item) => ({
          source: item.path,
          section: item.symbolName || `lines ${item.startLine}-${item.endLine}`,
          chunk_id: item.id,
        }));
        const quotes = result.items.map((item) => ({
          chunk_id: item.id,
          source: item.path,
          section: item.symbolName || `lines ${item.startLine}-${item.endLine}`,
          quote: item.content.slice(0, 400),
        }));

        if (result.items.length === 0) {
          return {
            content: [
              {
                type: 'text',
                text:
                  `Не знаю. Уточните запрос.\n\n`
                  + `Источники:\n- нет релевантных источников\n\n`
                  + `Цитаты:\n- нет релевантных цитат`,
              },
            ],
            structuredContent: {
              items: [],
              count: 0,
              meta: result.meta,
              sources: [],
              quotes: [],
              policy: {
                mustAnswerWithSources: true,
                mustAnswerWithQuotes: true,
                fallback: 'say_dont_know_and_ask_to_clarify',
              },
            },
          };
        }

        const formatted = result.items
          .map(
            (item, i) =>
              `### Result ${i + 1}\n` +
              `**File:** \`${item.path}\` (lines ${item.startLine}–${item.endLine})\n` +
              `**Section:** ${item.symbolName || `lines ${item.startLine}-${item.endLine}`}\n` +
              `**Chunk ID:** ${item.id}\n` +
              `**Relevance distance:** ${Number(item.distance).toFixed(4)}\n\n` +
              '```\n' +
              item.content +
              '\n```',
          )
          .join('\n\n---\n\n');

        return {
          content: [{ type: 'text', text: formatted }],
          structuredContent: {
            items: result.items,
            count: result.items.length,
            meta: result.meta,
            sources,
            quotes,
            policy: {
              mustAnswerWithSources: true,
              mustAnswerWithQuotes: true,
              fallback: 'say_dont_know_and_ask_to_clarify',
            },
          },
        };
      },
    );

    server.registerTool(
      'rag_list_sources',
      {
        title: 'RAG List Sources',
        description:
          'Lists the RAG knowledge sources available for a project, '
          + 'including their indexing status and last indexed timestamp. '
          + 'Use this to check whether the project has indexed content before calling rag_search.',
        annotations: { readOnlyHint: true, idempotentHint: true },
        inputSchema: {
          projectId: z.string().describe('Project UUID.'),
        },
      },
      async ({ projectId }) => {
        const sources = await this.ragService.listSources(projectId);

        if (sources.length === 0) {
          return {
            content: [
              {
                type: 'text',
                text: `No RAG knowledge sources configured for project ${projectId}.`,
              },
            ],
          };
        }

        const formatted = sources
          .map(
            (s) =>
              `- **${s.kind}** \`${s.rootPath}\` — status: **${s.status}**` +
              (s.lastIndexedAt
                ? ` | last indexed: ${new Date(s.lastIndexedAt).toISOString()}`
                : ' | never indexed') +
              (s.lastErrorText ? ` | error: ${s.lastErrorText.slice(0, 100)}` : ''),
          )
          .join('\n');

        return {
          content: [{ type: 'text', text: formatted }],
          structuredContent: { sources },
        };
      },
    );

    return server;
  }
}
