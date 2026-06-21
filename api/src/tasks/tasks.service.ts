import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BranchesService } from '../branches/branches.service';
import { ChatsService } from '../chats/chats.service';
import { CreateTaskStepDto } from '../common/dto/create-task-step.dto';
import { CreateTaskDto } from '../common/dto/create-task.dto';
import { UpdateTaskStepDto } from '../common/dto/update-task-step.dto';
import { UpdateTaskDto } from '../common/dto/update-task.dto';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';

const ALLOWED_STAGE_TRANSITIONS: Record<string, string[]> = {
  planning: ['execution', 'blocked', 'failed', 'paused'],
  execution: ['validation', 'blocked', 'failed', 'paused'],
  validation: ['execution', 'done', 'blocked', 'failed', 'paused'],
  done: [],
  blocked: ['planning', 'execution', 'validation', 'failed', 'paused'],
  failed: ['planning', 'execution', 'blocked', 'paused'],
  paused: ['planning', 'execution', 'validation', 'blocked', 'failed'],
};

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
    private readonly chatsService: ChatsService,
    private readonly branchesService: BranchesService,
  ) {}

  list(branchId?: string) {
    return this.prisma.task.findMany({
      where: branchId ? { branchId } : undefined,
      include: {
        steps: {
          orderBy: { seqNo: 'asc' },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async getOrThrow(id: string) {
    const task = await this.prisma.task.findUnique({
      where: { id },
      include: {
        steps: {
          orderBy: { seqNo: 'asc' },
        },
      },
    });

    if (!task) {
      throw new NotFoundException(`Task ${id} not found`);
    }

    return task;
  }

  async create(input: CreateTaskDto) {
    await this.projectsService.exists(input.projectId);
    await this.chatsService.getOrThrow(input.chatId);
    await this.branchesService.getOrThrow(input.branchId);

    const task = await this.prisma.task.create({
      data: {
        projectId: input.projectId,
        chatId: input.chatId,
        branchId: input.branchId,
        title: input.title,
        goal: input.goal ?? '',
        status: 'active',
        stage: input.stage ?? 'planning',
        currentStep: input.currentStep ?? 'Analyze request and prepare execution.',
        expectedAction: input.expectedAction ?? 'agent_plan',
      },
      include: {
        steps: {
          orderBy: { seqNo: 'asc' },
        },
      },
    });

    if (!task.steps.length) {
      await this.seedDefaultSteps(task.id);
    }

    return await this.getOrThrow(task.id);
  }

  async update(id: string, input: UpdateTaskDto) {
    const task = await this.getOrThrow(id);
    const nextStage = input.stage ?? task.stage;

    if (nextStage !== task.stage) {
      this.assertStageTransition(task.stage, nextStage);
    }

    const nextStatus =
      input.status
      ?? (nextStage === 'done'
        ? 'done'
        : nextStage === 'blocked'
          ? 'blocked'
          : nextStage === 'failed'
            ? 'failed'
            : undefined);

    this.assertWorkflowRules(task, nextStage, nextStatus, input.expectedAction);

    await this.prisma.task.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.goal !== undefined ? { goal: input.goal } : {}),
        ...(input.stage !== undefined ? { stage: input.stage } : {}),
        ...(nextStatus !== undefined ? { status: nextStatus } : {}),
        ...(input.currentStep !== undefined ? { currentStep: input.currentStep } : {}),
        ...(input.expectedAction !== undefined ? { expectedAction: input.expectedAction } : {}),
        ...(input.resultSummary !== undefined ? { resultSummary: input.resultSummary } : {}),
      },
    });

    return await this.getOrThrow(id);
  }

  async pause(id: string) {
    const task = await this.getOrThrow(id);
    if (task.stage === 'done' || task.status === 'done') {
      throw new BadRequestException('Completed task cannot be paused.');
    }

    if (task.stage === 'paused' || task.status === 'paused') {
      return task;
    }

    await this.prisma.task.update({
      where: { id },
      data: {
        stage: 'paused',
        status: 'paused',
        pauseRequested: true,
        pausedFromStage: task.stage,
        pausedFromStatus: task.status,
        pausedFromCurrentStep: task.currentStep,
        pausedFromExpectedAction: task.expectedAction,
        pausedAt: new Date(),
        currentStep: 'Task paused by user. Resume to continue from saved context.',
        expectedAction: 'user_resume_task',
      },
    });

    const activeRun = await this.prisma.run.findFirst({
      where: {
        taskId: id,
        status: { in: ['queued', 'running'] },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (activeRun?.status === 'queued') {
      await this.prisma.run.update({
        where: { id: activeRun.id },
        data: {
          status: 'paused',
          workerPhase: 'paused',
        },
      });
    } else if (activeRun?.status === 'running') {
      await this.prisma.run.update({
        where: { id: activeRun.id },
        data: {
          workerPhase: 'pause_requested',
          errorText: 'Pause requested by user. Worker will stop at the next safe checkpoint.',
        },
      });
    }

    return await this.getOrThrow(id);
  }

  async resume(id: string) {
    const task = await this.getOrThrow(id);
    if (task.stage !== 'paused' && task.status !== 'paused') {
      return task;
    }

    const restoredStage = task.pausedFromStage || 'execution';
    const restoredStatus = task.pausedFromStatus && task.pausedFromStatus !== 'paused'
      ? task.pausedFromStatus
      : restoredStage === 'blocked'
        ? 'blocked'
        : restoredStage === 'failed'
          ? 'failed'
          : 'active';

    await this.prisma.task.update({
      where: { id },
      data: {
        stage: restoredStage,
        status: restoredStatus,
        pauseRequested: false,
        currentStep: task.pausedFromCurrentStep || 'Resume execution from saved context.',
        expectedAction: task.pausedFromExpectedAction || 'agent_execute',
        resumedAt: new Date(),
      },
    });

    return await this.getOrThrow(id);
  }

  async createStep(input: CreateTaskStepDto) {
    await this.getOrThrow(input.taskId);

    const aggregate = await this.prisma.taskStep.aggregate({
      where: { taskId: input.taskId },
      _max: { seqNo: true },
    });

    return this.prisma.taskStep.create({
      data: {
        taskId: input.taskId,
        seqNo: (aggregate._max.seqNo ?? 0) + 1,
        title: input.title,
        description: input.description ?? '',
        stage: input.stage,
        status: 'pending',
        expectedAction: input.expectedAction ?? '',
      },
    });
  }

  async updateStep(id: string, input: UpdateTaskStepDto) {
    const current = await this.prisma.taskStep.findUnique({
      where: { id },
    });

    if (!current) {
      throw new NotFoundException(`Task step ${id} not found`);
    }

    return this.prisma.taskStep.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.stage !== undefined ? { stage: input.stage } : {}),
        ...(input.status !== undefined ? {
          status: input.status,
          ...(input.status === 'running' ? { startedAt: new Date() } : {}),
          ...((input.status === 'done' || input.status === 'failed' || input.status === 'blocked')
            ? { completedAt: new Date() }
            : {}),
        } : {}),
        ...(input.expectedAction !== undefined ? { expectedAction: input.expectedAction } : {}),
        ...(input.outputText !== undefined ? { outputText: input.outputText } : {}),
      },
    });
  }

  async getOrCreateActiveTask(params: {
    projectId: string;
    chatId: string;
    branchId: string;
    title: string;
    goal: string;
  }) {
    const existing = await this.prisma.task.findFirst({
      where: {
        branchId: params.branchId,
        status: { in: ['active', 'blocked', 'paused'] },
        stage: { in: ['planning', 'execution', 'validation', 'blocked', 'paused'] },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        steps: { orderBy: { seqNo: 'asc' } },
      },
    });

    if (existing) {
      return existing;
    }

    return await this.create({
      projectId: params.projectId,
      chatId: params.chatId,
      branchId: params.branchId,
      title: params.title,
      goal: params.goal,
      stage: 'planning',
      currentStep: 'Understand the request and define execution path.',
      expectedAction: 'agent_plan',
    });
  }

  private async seedDefaultSteps(taskId: string) {
    await this.prisma.taskStep.createMany({
      data: [
        {
          taskId,
          seqNo: 1,
          title: 'Planning',
          description: 'Understand the request, constraints, and implementation strategy.',
          stage: 'planning',
          status: 'pending',
          expectedAction: 'agent_plan',
          outputText: '',
        },
        {
          taskId,
          seqNo: 2,
          title: 'Execution',
          description: 'Apply changes and produce the requested result.',
          stage: 'execution',
          status: 'pending',
          expectedAction: 'agent_execute',
          outputText: '',
        },
        {
          taskId,
          seqNo: 3,
          title: 'Validation',
          description: 'Verify the result and determine whether the task is done.',
          stage: 'validation',
          status: 'pending',
          expectedAction: 'agent_validate',
          outputText: '',
        },
      ],
    });
  }

  private assertStageTransition(currentStage: string, nextStage: string) {
    const allowed = ALLOWED_STAGE_TRANSITIONS[currentStage] || [];
    if (!allowed.includes(nextStage)) {
      throw new BadRequestException(`Task stage transition ${currentStage} -> ${nextStage} is not allowed`);
    }
  }

  private assertWorkflowRules(
    task: any,
    nextStage: string,
    nextStatus?: string,
    nextExpectedAction?: string,
  ) {
    const planningStep = task.steps.find((step: any) => step.stage === 'planning');
    const executionStep = task.steps.find((step: any) => step.stage === 'execution');
    const validationStep = task.steps.find((step: any) => step.stage === 'validation');

    if (nextStage === 'execution' && task.stage === 'planning') {
      const waitingForApproval = task.expectedAction === 'user_confirm_plan'
        || nextExpectedAction === 'agent_execute';

      if (!waitingForApproval) {
        throw new BadRequestException('Execution cannot start before the plan is explicitly approved.');
      }
    }

    if (nextStage === 'validation') {
      if (!['execution', 'blocked', 'paused'].includes(task.stage)) {
        throw new BadRequestException('Validation can start only after execution.');
      }

      if (planningStep && planningStep.status !== 'done') {
        throw new BadRequestException('Validation cannot start before planning is completed.');
      }
    }

    if (nextStage === 'done') {
      if (task.stage !== 'validation') {
        throw new BadRequestException('Task cannot be completed before validation.');
      }

      if (!validationStep || validationStep.status !== 'done') {
        throw new BadRequestException('Task cannot be completed until the validation step is done.');
      }
    }

    if (nextStage === 'execution' && ['validation', 'blocked', 'paused'].includes(task.stage)) {
      if (planningStep && planningStep.status !== 'done') {
        throw new BadRequestException('Execution cannot continue until planning is completed.');
      }
    }

    if (nextStatus === 'done' && nextStage !== 'done') {
      throw new BadRequestException('Only tasks in done stage can have done status.');
    }

    if (nextStatus === 'blocked' && nextStage !== 'blocked') {
      throw new BadRequestException('Only tasks in blocked stage can have blocked status.');
    }

    if (executionStep && nextStage === 'validation' && executionStep.status === 'pending') {
      throw new BadRequestException('Validation cannot start before execution has started.');
    }
  }
}
