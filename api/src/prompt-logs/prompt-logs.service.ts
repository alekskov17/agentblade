import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type CreatePromptLogDto = {
  projectId: string;
  runId?: string;
  branchId?: string;
  chatId?: string;
  step: string;
  model: string;
  systemPrompt?: string;
  messagesJson: unknown[];
  response?: string;
  inputTokens?: number;
  outputTokens?: number;
  durationMs?: number;
};

@Injectable()
export class PromptLogsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreatePromptLogDto) {
    return this.prisma.promptLog.create({
      data: {
        projectId: dto.projectId,
        runId: dto.runId ?? null,
        branchId: dto.branchId ?? null,
        chatId: dto.chatId ?? null,
        step: dto.step,
        model: dto.model,
        systemPrompt: dto.systemPrompt ?? null,
        messagesJson: (dto.messagesJson ?? []) as Prisma.InputJsonValue,
        response: dto.response ?? null,
        inputTokens: dto.inputTokens ?? null,
        outputTokens: dto.outputTokens ?? null,
        durationMs: dto.durationMs ?? null,
      },
    });
  }

  async list(projectId: string, opts: { step?: string; runId?: string; limit?: number; offset?: number }) {
    const where: Prisma.PromptLogWhereInput = { projectId };
    if (opts.step) where.step = opts.step;
    if (opts.runId) where.runId = opts.runId;

    const limit = Math.min(opts.limit ?? 50, 200);
    const offset = opts.offset ?? 0;

    const [items, total] = await Promise.all([
      this.prisma.promptLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
        select: {
          id: true,
          projectId: true,
          runId: true,
          branchId: true,
          chatId: true,
          step: true,
          model: true,
          inputTokens: true,
          outputTokens: true,
          durationMs: true,
          createdAt: true,
          // Exclude large fields from list
          systemPrompt: false,
          messagesJson: false,
          response: false,
        },
      }),
      this.prisma.promptLog.count({ where }),
    ]);

    return { items, total, limit, offset };
  }

  async get(id: string) {
    return this.prisma.promptLog.findUnique({ where: { id } });
  }

  async deleteOld(projectId: string, keepDays = 7) {
    const cutoff = new Date(Date.now() - keepDays * 86400_000);
    const result = await this.prisma.promptLog.deleteMany({
      where: { projectId, createdAt: { lt: cutoff } },
    });
    return { deleted: result.count };
  }
}
