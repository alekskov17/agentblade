import { Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class SummaryMcpService {
  constructor(private readonly prisma: PrismaService) {}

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
      name: 'system-summary',
      version: '0.1.0',
    });

    server.registerTool('summarize_messages', {
      title: 'Summarize Messages',
      description:
        'Summarizes a list of messages from a branch using the project AI model. '
        + 'Returns a compressed single-text representation of the conversation. '
        + 'Use this to compress long conversation history before passing it as context.',
      annotations: { readOnlyHint: false, idempotentHint: false },
      inputSchema: {
        projectId: z.string().describe('Project UUID — used to resolve the API key and model.'),
        branchId: z.string().describe('Branch UUID whose messages will be summarized.'),
        limit: z.number().int().positive().max(200).optional().describe('Max number of recent messages to include. Default: 50.'),
        instructions: z.string().optional().describe(
          'Optional focus instructions for the summarizer. '
          + 'E.g. "Focus on decisions made and action items." '
          + 'Default: produce a concise factual summary.'
        ),
      },
    }, async ({ projectId, branchId, limit, instructions }) => {
      const memory = await this.prisma.projectMemory.findUnique({
        where: { projectId },
        select: { preferencesJson: true },
      });
      if (!memory) throw new Error(`Project memory for ${projectId} not found`);

      const prefs = (memory.preferencesJson ?? {}) as Record<string, any>;
      const apiSettings = (prefs.apiSettings ?? {}) as Record<string, any>;
      const apiKey: string = apiSettings.apiKey || '';
      const model: string = apiSettings.model || 'claude-haiku-4-5-20251001';

      if (!apiKey) throw new Error('Project has no API key configured in Settings → API.');

      const messages = await this.prisma.message.findMany({
        where: { branchId },
        orderBy: { createdAt: 'asc' },
        take: limit ?? 50,
        select: { role: true, contentText: true, createdAt: true },
      });

      if (!messages.length) {
        return { content: [{ type: 'text', text: 'No messages found in this branch.' }] };
      }

      const transcript = messages
        .map((m) => `[${m.role.toUpperCase()}] ${m.contentText || ''}`)
        .join('\n\n');

      const systemPrompt = instructions
        ? `Summarize the following conversation. ${instructions}`
        : 'Summarize the following conversation concisely. Capture: key decisions, actions taken, current state, and any open items. Be factual and brief.';

      const result = await this.callAnthropicApi({
        apiKey,
        model,
        system: systemPrompt,
        userContent: transcript,
        maxTokens: 1024,
      });

      return {
        content: [{ type: 'text', text: result }],
        structuredContent: { summary: result, messageCount: messages.length },
      };
    });

    server.registerTool('summarize_text', {
      title: 'Summarize Text',
      description:
        'Compresses arbitrary text using the project AI model. '
        + 'Use this to shorten large documents, code files, or any long content before including it in context.',
      annotations: { readOnlyHint: false, idempotentHint: false },
      inputSchema: {
        projectId: z.string().describe('Project UUID — used to resolve the API key and model.'),
        text: z.string().describe('Text to compress/summarize.'),
        instructions: z.string().optional().describe(
          'Focus instructions. E.g. "Extract only error messages." Default: concise summary.'
        ),
        maxTokens: z.number().int().positive().max(4096).optional().describe('Max output tokens. Default: 512.'),
      },
    }, async ({ projectId, text, instructions, maxTokens }) => {
      const memory = await this.prisma.projectMemory.findUnique({
        where: { projectId },
        select: { preferencesJson: true },
      });
      if (!memory) throw new Error(`Project memory for ${projectId} not found`);

      const prefs = (memory.preferencesJson ?? {}) as Record<string, any>;
      const apiSettings = (prefs.apiSettings ?? {}) as Record<string, any>;
      const apiKey: string = apiSettings.apiKey || '';
      const model: string = apiSettings.model || 'claude-haiku-4-5-20251001';

      if (!apiKey) throw new Error('Project has no API key configured in Settings → API.');

      const systemPrompt = instructions
        ? `Summarize / compress the following content. ${instructions}`
        : 'Compress and summarize the following content. Be concise and factual. Preserve all important details.';

      const result = await this.callAnthropicApi({
        apiKey,
        model,
        system: systemPrompt,
        userContent: text,
        maxTokens: maxTokens ?? 512,
      });

      return {
        content: [{ type: 'text', text: result }],
        structuredContent: { summary: result, originalLength: text.length },
      };
    });

    return server;
  }

  private async callAnthropicApi(opts: {
    apiKey: string;
    model: string;
    system: string;
    userContent: string;
    maxTokens: number;
  }): Promise<string> {
    const { apiKey, model, system, userContent, maxTokens } = opts;

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: userContent }],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Anthropic API error ${response.status}: ${errText.slice(0, 300)}`);
    }

    const data = (await response.json()) as any;
    return data?.content?.[0]?.text ?? '';
  }
}
