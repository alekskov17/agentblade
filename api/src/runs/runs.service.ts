import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BranchesService } from '../branches/branches.service';
import { ChatsService } from '../chats/chats.service';
import { CreateRunDto } from '../common/dto/create-run.dto';
import { UpdateRunAuditDto } from '../common/dto/update-run-audit.dto';
import { UpdateRunStatusDto } from '../common/dto/update-run-status.dto';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { QueueService } from '../queue/queue.service';
import { TasksService } from '../tasks/tasks.service';

@Injectable()
export class RunsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
    private readonly chatsService: ChatsService,
    private readonly branchesService: BranchesService,
    private readonly queueService: QueueService,
    private readonly tasksService: TasksService,
  ) {}

  list(branchId?: string) {
    return this.prisma.run.findMany({
      where: branchId ? { branchId } : undefined,
      include: {
        task: {
          include: {
            steps: {
              orderBy: { seqNo: 'asc' },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  getOrThrow(id: string) {
    return this.prisma.run.findUniqueOrThrow({
      where: { id },
      include: {
        task: {
          include: {
            steps: {
              orderBy: { seqNo: 'asc' },
            },
          },
        },
      },
    });
  }

  async create(input: CreateRunDto) {
    await this.projectsService.exists(input.projectId);
    await this.chatsService.getOrThrow(input.chatId);
    const branch = await this.branchesService.getOrThrow(input.branchId);

    const chat = await this.chatsService.getOrThrow(input.chatId);
    const project = await this.projectsService.getOrThrow(input.projectId);
    const latestUserMessage = await this.prisma.message.findFirst({
      where: {
        branchId: branch.id,
        role: 'user',
      },
      orderBy: { seqNo: 'desc' },
    });

    const task = await this.tasksService.getOrCreateActiveTask({
      projectId: input.projectId,
      chatId: input.chatId,
      branchId: branch.id,
      title: latestUserMessage?.contentText?.trim()?.slice(0, 80) || branch.title || 'Branch task',
      goal: branch.workingMemoryGoal || latestUserMessage?.contentText || '',
    });

    if (task.stage === 'paused' || task.status === 'paused' || task.pauseRequested) {
      throw new BadRequestException('Task is paused. Resume it before starting a new run.');
    }

    const run = await this.prisma.run.create({
      data: {
        projectId: input.projectId,
        chatId: input.chatId,
        branchId: branch.id,
        taskId: task.id,
        status: input.status ?? 'queued',
        workerPhase: input.status === 'completed' ? 'completed' : input.status === 'failed' ? 'failed' : 'queued',
        runMode: input.runMode ?? 'interactive_chat',
        model: project.defaultModel,
        temperature: new Prisma.Decimal(project.defaultTemperature),
        maxTokens: project.defaultMaxTokens,
        systemPromptSnapshot: project.defaultSystemPrompt,
        contextStrategySnapshot: project.defaultContextStrategy,
        policyModeSnapshot: project.policyMode,
        summaryUsed: branch.shortTermSummary,
        workingMemoryBlockUsed: this.buildWorkingMemoryBlock(branch),
        projectMemoryBlockUsed: JSON.stringify(
          chat.projectId === project.id ? project.projectMemory : {},
        ),
      },
    });

    await this.queueService.enqueueRun(run.id);
    return run;
  }

  private buildWorkingMemoryBlock(branch: {
    workingMemoryGoal?: string | null;
    workingMemoryCurrentTask?: string | null;
    workingMemoryConstraintsJson?: unknown;
    workingMemoryDecisionsJson?: unknown;
    workingMemoryFactsJson?: unknown;
    workingMemoryNotesJson?: unknown;
    shortTermSummary?: string | null;
  }) {
    const blocks: string[] = [];

    if (branch.workingMemoryGoal) {
      blocks.push(`Goal:\n${branch.workingMemoryGoal}`);
    }

    if (branch.workingMemoryCurrentTask) {
      blocks.push(`Current task:\n${branch.workingMemoryCurrentTask}`);
    }

    if (Array.isArray(branch.workingMemoryConstraintsJson) && branch.workingMemoryConstraintsJson.length) {
      blocks.push(`Constraints:\n${JSON.stringify(branch.workingMemoryConstraintsJson, null, 2)}`);
    }

    if (Array.isArray(branch.workingMemoryDecisionsJson) && branch.workingMemoryDecisionsJson.length) {
      blocks.push(`Decisions:\n${JSON.stringify(branch.workingMemoryDecisionsJson, null, 2)}`);
    }

    if (branch.workingMemoryFactsJson && typeof branch.workingMemoryFactsJson === 'object') {
      const facts = JSON.stringify(branch.workingMemoryFactsJson, null, 2);
      if (facts !== '{}' && facts !== 'null') {
        blocks.push(`Facts:\n${facts}`);
      }
    }

    if (Array.isArray(branch.workingMemoryNotesJson) && branch.workingMemoryNotesJson.length) {
      blocks.push(`Notes:\n${JSON.stringify(branch.workingMemoryNotesJson, null, 2)}`);
    }

    if (branch.shortTermSummary) {
      blocks.push(`Recent summary:\n${branch.shortTermSummary}`);
    }

    return blocks.join('\n\n');
  }

  async updateStatus(id: string, input: UpdateRunStatusDto) {
    const currentRun = await this.getOrThrow(id);
    const data: Prisma.RunUpdateInput = {
      status: input.status,
      ...(input.workerPhase !== undefined ? { workerPhase: input.workerPhase } : {}),
      errorText: input.errorText ?? null,
    };

    if (input.status === 'running') {
      data.startedAt = new Date();
      if (input.workerPhase === undefined) {
        data.workerPhase = 'running';
      }
    }

    if (input.status === 'completed' || input.status === 'failed') {
      data.completedAt = new Date();
      if (input.workerPhase === undefined) {
        data.workerPhase = input.status;
      }
    }

    const updatedRun = await this.prisma.run.update({
      where: { id },
      data,
    });

    if (currentRun.taskId) {
      await this.syncTaskWithRun(currentRun.taskId, input.status, input.errorText ?? '');
    }

    return updatedRun;
  }

  async updateAudit(id: string, input: UpdateRunAuditDto) {
    return this.prisma.run.update({
      where: { id },
      data: {
        ...(input.taskStateAuditText !== undefined ? { taskStateAuditText: input.taskStateAuditText } : {}),
        ...(input.taskStepAuditText !== undefined ? { taskStepAuditText: input.taskStepAuditText } : {}),
        ...(input.taskAuditSource !== undefined ? { taskAuditSource: input.taskAuditSource } : {}),
      },
      include: {
        task: {
          include: {
            steps: {
              orderBy: { seqNo: 'asc' },
            },
          },
        },
      },
    });
  }

  private async syncStepStatus(stepId: string | undefined, status: string, outputText?: string) {
    if (!stepId) {
      return;
    }

    await this.tasksService.updateStep(stepId, {
      status,
      ...(outputText !== undefined ? { outputText } : {}),
    });
  }

  private async syncTaskWithRun(taskId: string, runStatus: string, errorText: string) {
    const task = await this.tasksService.getOrThrow(taskId);
    if (task.stage === 'paused' || task.status === 'paused' || task.pauseRequested) {
      return;
    }
    const steps = task.steps || [];
    const planning = steps.find((step) => step.stage === 'planning');
    const execution = steps.find((step) => step.stage === 'execution');
    const validation = steps.find((step) => step.stage === 'validation');

    if (runStatus === 'running') {
      if (task.stage === 'planning') {
        await this.syncStepStatus(planning?.id, 'running');
      } else if (task.stage === 'execution') {
        await this.syncStepStatus(planning?.id, 'done', planning?.outputText || 'Request reviewed and execution path selected.');
        await this.syncStepStatus(execution?.id, 'running');
      } else if (task.stage === 'validation') {
        await this.syncStepStatus(planning?.id, 'done', planning?.outputText || 'Request reviewed and execution path selected.');
        await this.syncStepStatus(execution?.id, execution?.status === 'done' ? 'done' : 'running');
        await this.syncStepStatus(validation?.id, 'running');
      }
      return;
    }

    if (runStatus === 'completed') {
      if (task.stage === 'planning') {
        await this.syncStepStatus(planning?.id, 'running', task.currentStep || 'Planning is in progress and waiting for the next action.');
        return;
      }

      if (task.stage === 'blocked' || task.status === 'blocked') {
        if (planning && planning.status === 'running') {
          await this.syncStepStatus(planning.id, 'blocked', task.currentStep || 'Planning is blocked until missing input is provided.');
        }
        if (execution && execution.status === 'running') {
          await this.syncStepStatus(execution.id, 'blocked', task.currentStep || 'Execution is blocked until missing input is provided.');
        }
        if (validation && validation.status !== 'done') {
          await this.syncStepStatus(validation.id, 'blocked', task.currentStep || 'Validation is blocked until missing input is provided.');
        }
        return;
      }

      if (task.stage === 'execution') {
        await this.syncStepStatus(planning?.id, 'done', planning?.outputText || 'Implementation plan was prepared.');
        await this.syncStepStatus(execution?.id, 'running', task.currentStep || 'Execution continues with the prepared plan.');
        return;
      }

      if (task.stage === 'validation') {
        await this.syncStepStatus(planning?.id, 'done', planning?.outputText || 'Implementation plan was prepared.');
        await this.syncStepStatus(execution?.id, 'done', execution?.outputText || 'Agent completed the execution pass for the task.');
        await this.syncStepStatus(validation?.id, 'running', task.currentStep || 'Validation is waiting for explicit review or follow-up checks.');
        return;
      }

      if (task.stage === 'done' || task.status === 'done') {
        await this.syncStepStatus(planning?.id, 'done', planning?.outputText || 'Implementation plan was prepared.');
        await this.syncStepStatus(execution?.id, 'done', execution?.outputText || 'Agent completed the execution pass for the task.');
        await this.syncStepStatus(validation?.id, 'done', validation?.outputText || 'Validation was completed successfully.');
        return;
      }

      if (task.stage === 'failed' || task.status === 'failed') {
        await this.syncStepStatus(execution?.id, 'failed', errorText || task.currentStep || 'Run failed during execution.');
      }
      return;
    }

    if (runStatus === 'failed') {
      await this.syncStepStatus(planning?.id, planning?.status === 'running' ? 'failed' : planning?.status || 'pending', errorText || planning?.outputText || 'Run failed.');
      if (execution && execution.status !== 'failed') {
        await this.tasksService.updateStep(execution.id, {
          status: 'failed',
          outputText: errorText || 'Run failed during execution.',
        });
      }
      await this.tasksService.update(taskId, {
        stage: 'failed',
        currentStep: 'Resolve the failure before retrying.',
        expectedAction: 'investigate_run_failure',
        resultSummary: errorText || 'Run failed.',
        status: 'failed',
      });
    }
  }

  async setActivity(runId: string, message: string) {
    await this.queueService.setRunActivity(runId, message);
  }

  async getActivity(runId: string) {
    return this.queueService.getRunActivity(runId);
  }

  async clearActivity(runId: string) {
    await this.queueService.clearRunActivity(runId);
  }
}
