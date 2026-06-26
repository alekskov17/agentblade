import { Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { ScheduledJobsService } from './scheduled-jobs.service';

const scheduleJsonSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('once').describe('Single run at a specific datetime'),
    runAt: z.string().describe('ISO-8601 UTC datetime when the job will run. Example: "2026-07-01T10:05:00Z"'),
  }).describe('Run once at a specific time'),
  z.object({
    type: z.literal('interval').describe('Repeat every N milliseconds'),
    intervalMs: z.number().int().positive().describe('Interval in MILLISECONDS. 5 minutes = 300000, 1 hour = 3600000, 1 day = 86400000'),
  }).describe('Repeat on a fixed interval'),
  z.object({
    type: z.literal('cron').describe('Repeat on a cron schedule'),
    cron: z.string().describe('Standard cron expression, e.g. "0 9 * * 1-5" = 9am weekdays'),
  }).describe('Repeat on a cron schedule'),
]).describe(
  'When to run the job. Must be one of: ' +
  '{"type":"once","runAt":"2026-07-01T10:00:00Z"} | ' +
  '{"type":"interval","intervalMs":300000} | ' +
  '{"type":"cron","cron":"0 9 * * 1-5"}'
);

const targetJsonSchema = z.object({
  type: z.literal('run').describe('MUST be the exact string "run". Values like "command", "script", "shell", "task" are INVALID.'),
  prompt: z.string().describe('The instruction the agent will execute when this job fires'),
  chatId: z.string().optional().describe('Chat UUID for context (use the current chat ID)'),
  branchId: z.string().optional().describe('Branch UUID for context (use the current branch ID)'),
  taskId: z.string().optional(),
  systemPromptSnapshot: z.string().optional(),
}).describe('What to execute. type MUST be "run"');

@Injectable()
export class ScheduledJobsMcpService {
  constructor(private readonly scheduledJobsService: ScheduledJobsService) {}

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
      name: 'system-scheduled-jobs',
      version: '0.1.0',
    });

    server.registerTool('list_scheduled_jobs', {
      title: 'List Scheduled Jobs',
      description: 'Returns all scheduled jobs for the given project. Use this to see what recurring or one-time runs are already configured.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        projectId: z.string().describe('Project ID to list jobs for'),
      },
    }, async ({ projectId }) => {
      const items = await this.scheduledJobsService.list(projectId);
      return {
        content: [{ type: 'text', text: JSON.stringify(items, null, 2) }],
        structuredContent: { items },
      };
    });

    server.registerTool('create_scheduled_job', {
      title: 'Create Scheduled Job',
      description:
        'Schedules a recurring or one-time agent run for a project.\n\n'
        + 'EXAMPLE (run once in 5 minutes):\n'
        + '  projectId: "<real UUID from context>"\n'
        + '  name: "My job"\n'
        + '  scheduleJson: {"type":"once","runAt":"2026-06-25T20:10:00Z"}\n'
        + '  targetJson: {"type":"run","prompt":"Do the task","chatId":"...","branchId":"..."}\n\n'
        + 'scheduleJson.type must be exactly one of: "once" | "interval" | "cron"\n'
        + 'targetJson.type must be exactly: "run"',
      annotations: { readOnlyHint: false, idempotentHint: false },
      inputSchema: {
        projectId: z.string().describe('Real project UUID from the runtime context. Never use "default" or a placeholder.'),
        name: z.string().describe('Human-readable job name'),
        description: z.string().optional().describe('Optional description'),
        kind: z.string().optional().describe('Optional, defaults to "agent-run"'),
        scheduleJson: scheduleJsonSchema,
        targetJson: targetJsonSchema,
        timezone: z.string().optional().describe('IANA timezone, default UTC'),
        maxFailures: z.number().optional().describe('Max consecutive failures before pausing, default 3'),
      },
    }, async (input) => {
      const job = await this.scheduledJobsService.create(input as any);
      return {
        content: [{ type: 'text', text: JSON.stringify(job, null, 2) }],
        structuredContent: job,
      };
    });

    server.registerTool('update_scheduled_job', {
      title: 'Update Scheduled Job',
      description: 'Updates an existing scheduled job. Can change status (active/paused/cancelled), schedule, target prompt, or other fields.',
      annotations: { readOnlyHint: false, idempotentHint: true },
      inputSchema: {
        id: z.string().describe('Scheduled job ID'),
        name: z.string().optional(),
        description: z.string().optional(),
        status: z.enum(['active', 'paused', 'cancelled']).optional().describe('Job status'),
        scheduleJson: scheduleJsonSchema.optional(),
        targetJson: targetJsonSchema.optional(),
        timezone: z.string().optional(),
        maxFailures: z.number().optional(),
      },
    }, async ({ id, ...rest }) => {
      const job = await this.scheduledJobsService.update(id, rest as any);
      return {
        content: [{ type: 'text', text: JSON.stringify(job, null, 2) }],
        structuredContent: job,
      };
    });

    server.registerTool('delete_scheduled_job', {
      title: 'Delete Scheduled Job',
      description: 'Permanently deletes a scheduled job. Use update_scheduled_job with status=cancelled if you want to keep the record.',
      annotations: { readOnlyHint: false, destructiveHint: true },
      inputSchema: {
        id: z.string().describe('Scheduled job ID to delete'),
      },
    }, async ({ id }) => {
      const result = await this.scheduledJobsService.remove(id);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    });

    return server;
  }
}
