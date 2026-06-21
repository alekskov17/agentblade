import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BranchesService } from '../branches/branches.service';
import { ChatsService } from '../chats/chats.service';
import { CreateRunDto } from '../common/dto/create-run.dto';
import { UpdateRunStatusDto } from '../common/dto/update-run-status.dto';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { QueueService } from '../queue/queue.service';

@Injectable()
export class RunsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
    private readonly chatsService: ChatsService,
    private readonly branchesService: BranchesService,
    private readonly queueService: QueueService,
  ) {}

  list(branchId?: string) {
    return this.prisma.run.findMany({
      where: branchId ? { branchId } : undefined,
      orderBy: { createdAt: 'desc' },
    });
  }

  getOrThrow(id: string) {
    return this.prisma.run.findUniqueOrThrow({
      where: { id },
    });
  }

  async create(input: CreateRunDto) {
    await this.projectsService.exists(input.projectId);
    await this.chatsService.getOrThrow(input.chatId);
    const branch = await this.branchesService.getOrThrow(input.branchId);

    const chat = await this.chatsService.getOrThrow(input.chatId);
    const project = await this.projectsService.getOrThrow(input.projectId);

    const run = await this.prisma.run.create({
      data: {
        projectId: input.projectId,
        chatId: input.chatId,
        branchId: branch.id,
        status: input.status ?? 'queued',
        runMode: input.runMode ?? 'interactive_chat',
        model: project.defaultModel,
        temperature: new Prisma.Decimal(project.defaultTemperature),
        maxTokens: project.defaultMaxTokens,
        systemPromptSnapshot: project.defaultSystemPrompt,
        contextStrategySnapshot: project.defaultContextStrategy,
        policyModeSnapshot: project.policyMode,
        summaryUsed: branch.shortTermSummary,
        workingMemoryBlockUsed: [
          branch.workingMemoryGoal,
          branch.workingMemoryCurrentTask,
        ]
          .filter(Boolean)
          .join('\n'),
        projectMemoryBlockUsed: JSON.stringify(
          chat.projectId === project.id ? project.projectMemory : {},
        ),
      },
    });

    await this.queueService.enqueueRun(run.id);
    return run;
  }

  async updateStatus(id: string, input: UpdateRunStatusDto) {
    const data: Prisma.RunUpdateInput = {
      status: input.status,
      errorText: input.errorText ?? null,
    };

    if (input.status === 'running') {
      data.startedAt = new Date();
    }

    if (input.status === 'completed' || input.status === 'failed') {
      data.completedAt = new Date();
    }

    return this.prisma.run.update({
      where: { id },
      data,
    });
  }
}
