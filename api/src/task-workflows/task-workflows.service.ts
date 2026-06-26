import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateTaskWorkflowDefinitionDto } from '../common/dto/create-task-workflow-definition.dto';
import { CreateTaskWorkflowExecutionDto } from '../common/dto/create-task-workflow-execution.dto';
import { CreateTaskWorkflowNodeExecutionDto } from '../common/dto/create-task-workflow-node-execution.dto';
import { SubmitTaskWorkflowUserInputDto } from '../common/dto/submit-task-workflow-user-input.dto';
import { UpdateTaskWorkflowDefinitionDto } from '../common/dto/update-task-workflow-definition.dto';
import { UpdateTaskWorkflowExecutionDto } from '../common/dto/update-task-workflow-execution.dto';
import { UpdateTaskWorkflowNodeExecutionDto } from '../common/dto/update-task-workflow-node-execution.dto';
import { MessagesService } from '../messages/messages.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { RunsService } from '../runs/runs.service';
import { TasksService } from '../tasks/tasks.service';

type JsonObject = Record<string, unknown>;

@Injectable()
export class TaskWorkflowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
    private readonly tasksService: TasksService,
    private readonly messagesService: MessagesService,
    private readonly runsService: RunsService,
  ) {}

  async list(projectId?: string) {
    return await this.prisma.taskWorkflowDefinition.findMany({
      where: projectId ? { projectId } : undefined,
      include: this.definitionListInclude(),
      orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
    });
  }

  async create(input: CreateTaskWorkflowDefinitionDto) {
    await this.projectsService.exists(input.projectId);

    const name = String(input.name || '').trim();
    const slug = this.normalizeSlug(input.slug);
    if (!name || !slug) {
      throw new BadRequestException('Workflow name and slug are required');
    }

    const graphJson = this.normalizeGraphJson(input.graphJson);
    const topLevelStateMapJson = this.normalizeTopLevelStateMapJson(
      input.topLevelStateMapJson,
    );

    const definition = await this.prisma.taskWorkflowDefinition.create({
      data: {
        projectId: input.projectId,
        name,
        slug,
        description: String(input.description || '').trim(),
        status: 'draft',
        currentVersionNo: 1,
        versions: {
          create: {
            versionNo: 1,
            status: 'draft',
            graphJson: graphJson as Prisma.InputJsonValue,
            topLevelStateMapJson: topLevelStateMapJson as Prisma.InputJsonValue,
          },
        },
      },
      select: { id: true },
    });

    return await this.getOrThrow(definition.id);
  }

  async getOrThrow(id: string) {
    const definition = await this.prisma.taskWorkflowDefinition.findUnique({
      where: { id },
      include: this.definitionDetailInclude(),
    });

    if (!definition) {
      throw new NotFoundException(`Task workflow definition ${id} not found`);
    }

    return definition;
  }

  async update(id: string, input: UpdateTaskWorkflowDefinitionDto) {
    const definition = await this.getOrThrow(id);

    const definitionData: Prisma.TaskWorkflowDefinitionUpdateInput = {};

    if (input.name !== undefined) {
      const name = String(input.name || '').trim();
      if (!name) {
        throw new BadRequestException('Workflow name cannot be empty');
      }
      definitionData.name = name;
    }

    if (input.slug !== undefined) {
      const slug = this.normalizeSlug(input.slug);
      if (!slug) {
        throw new BadRequestException('Workflow slug cannot be empty');
      }
      definitionData.slug = slug;
    }

    if (input.description !== undefined) {
      definitionData.description = String(input.description || '').trim();
    }

    if (input.status !== undefined) {
      definitionData.status = String(input.status || '').trim() || 'draft';
    }

    if (Object.keys(definitionData).length) {
      await this.prisma.taskWorkflowDefinition.update({
        where: { id },
        data: definitionData,
      });
    }

    if (input.graphJson !== undefined || input.topLevelStateMapJson !== undefined) {
      await this.upsertDraftVersion(definition, input.graphJson, input.topLevelStateMapJson);
    }

    return await this.getOrThrow(id);
  }

  async publish(id: string) {
    const definition = await this.getOrThrow(id);
    const draftVersion = [...definition.versions]
      .filter((item) => item.status === 'draft')
      .sort((a, b) => b.versionNo - a.versionNo)[0];

    if (!draftVersion) {
      throw new BadRequestException('No draft version is available to publish');
    }

    const publishedAt = new Date();

    await this.prisma.taskWorkflowVersion.update({
      where: { id: draftVersion.id },
      data: {
        status: 'published',
        publishedAt,
      },
    });

    await this.prisma.taskWorkflowDefinition.update({
      where: { id },
      data: {
        status: 'active',
        activeVersionId: draftVersion.id,
        currentVersionNo: draftVersion.versionNo,
      },
    });

    return await this.getOrThrow(id);
  }

  async remove(id: string) {
    const definition = await this.getOrThrow(id);

    const activeProject = await this.prisma.project.findFirst({
      where: { activeTaskWorkflowDefinitionId: id },
      select: { id: true, name: true },
    });

    if (activeProject) {
      throw new BadRequestException(
        `Cannot delete workflow that is currently active in project "${activeProject.name}". Unassign it first.`,
      );
    }

    await this.prisma.taskWorkflowDefinition.delete({ where: { id } });
    return { deleted: true, id };
  }

  async assignToProject(id: string, projectId?: string) {
    const definition = await this.getOrThrow(id);
    const targetProjectId = String(projectId || definition.projectId).trim();
    if (!targetProjectId) {
      throw new BadRequestException('Project id is required');
    }

    if (targetProjectId !== definition.projectId) {
      throw new BadRequestException('Workflow definition can only be assigned to its own project');
    }

    await this.projectsService.exists(targetProjectId);

    await this.prisma.project.update({
      where: { id: targetProjectId },
      data: {
        activeTaskWorkflowDefinitionId: id,
      },
    });

    return await this.projectsService.getOrThrow(targetProjectId);
  }

  async listExecutions(workflowDefinitionId: string) {
    await this.ensureExists(workflowDefinitionId);

    return await this.prisma.taskWorkflowExecution.findMany({
      where: { workflowDefinitionId },
      include: {
        nodeExecutions: {
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createExecution(
    workflowDefinitionId: string,
    input: CreateTaskWorkflowExecutionDto,
  ) {
    const definition = await this.getOrThrow(workflowDefinitionId);
    const workflowVersion = definition.versions.find((item) => item.id === input.workflowVersionId);

    if (!workflowVersion) {
      throw new BadRequestException('Workflow version does not belong to the selected definition');
    }

    return await this.prisma.taskWorkflowExecution.create({
      data: {
        workflowDefinitionId,
        workflowVersionId: workflowVersion.id,
        taskId: input.taskId || null,
        runId: input.runId || null,
        status: String(input.status || 'running').trim() || 'running',
        currentNodeKey: String(input.currentNodeKey || '').trim() || null,
        waitingReason: String(input.waitingReason || '').trim() || null,
        stateJson: this.normalizeJsonObject(input.stateJson) as Prisma.InputJsonValue,
        resultJson: this.normalizeJsonObject(input.resultJson) as Prisma.InputJsonValue,
        startedAt: new Date(),
      },
      include: {
        nodeExecutions: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  async updateExecution(id: string, input: UpdateTaskWorkflowExecutionDto) {
    await this.getExecutionOrThrow(id);

    const status = input.status !== undefined
      ? String(input.status || '').trim() || 'running'
      : undefined;

    return await this.prisma.taskWorkflowExecution.update({
      where: { id },
      data: {
        ...(status !== undefined ? { status } : {}),
        ...(input.currentNodeKey !== undefined
          ? { currentNodeKey: String(input.currentNodeKey || '').trim() || null }
          : {}),
        ...(input.waitingReason !== undefined
          ? { waitingReason: String(input.waitingReason || '').trim() || null }
          : {}),
        ...(input.stateJson !== undefined
          ? { stateJson: this.normalizeJsonObject(input.stateJson) as Prisma.InputJsonValue }
          : {}),
        ...(input.resultJson !== undefined
          ? { resultJson: this.normalizeJsonObject(input.resultJson) as Prisma.InputJsonValue }
          : {}),
        ...(input.errorText !== undefined
          ? { errorText: String(input.errorText || '').trim() || null }
          : {}),
        ...((status === 'completed' || status === 'failed')
          ? { completedAt: new Date() }
          : {}),
      },
      include: {
        nodeExecutions: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  async createNodeExecution(
    workflowExecutionId: string,
    input: CreateTaskWorkflowNodeExecutionDto,
  ) {
    await this.getExecutionOrThrow(workflowExecutionId);

    const nodeKey = String(input.nodeKey || '').trim();
    const nodeType = String(input.nodeType || '').trim();
    if (!nodeKey || !nodeType) {
      throw new BadRequestException('Node key and node type are required');
    }

    return await this.prisma.taskWorkflowNodeExecution.create({
      data: {
        workflowExecutionId,
        nodeKey,
        nodeType,
        status: String(input.status || 'running').trim() || 'running',
        inputJson: this.normalizeJsonObject(input.inputJson) as Prisma.InputJsonValue,
        outputJson: this.normalizeJsonObject(input.outputJson) as Prisma.InputJsonValue,
        selectedEdgeKey: String(input.selectedEdgeKey || '').trim() || null,
        startedAt: new Date(),
      },
    });
  }

  async updateNodeExecution(id: string, input: UpdateTaskWorkflowNodeExecutionDto) {
    await this.getNodeExecutionOrThrow(id);

    const status = input.status !== undefined
      ? String(input.status || '').trim() || 'running'
      : undefined;

    return await this.prisma.taskWorkflowNodeExecution.update({
      where: { id },
      data: {
        ...(status !== undefined ? { status } : {}),
        ...(input.inputJson !== undefined
          ? { inputJson: this.normalizeJsonObject(input.inputJson) as Prisma.InputJsonValue }
          : {}),
        ...(input.outputJson !== undefined
          ? { outputJson: this.normalizeJsonObject(input.outputJson) as Prisma.InputJsonValue }
          : {}),
        ...(input.selectedEdgeKey !== undefined
          ? { selectedEdgeKey: String(input.selectedEdgeKey || '').trim() || null }
          : {}),
        ...(input.errorText !== undefined
          ? { errorText: String(input.errorText || '').trim() || null }
          : {}),
        ...((status === 'completed' || status === 'failed')
          ? { completedAt: new Date() }
          : {}),
      },
    });
  }

  async submitUserInput(id: string, input: SubmitTaskWorkflowUserInputDto) {
    const execution = await this.prisma.taskWorkflowExecution.findUnique({
      where: { id },
      include: {
        nodeExecutions: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!execution) {
      throw new NotFoundException(`Task workflow execution ${id} not found`);
    }

    if (execution.status !== 'waiting') {
      throw new BadRequestException('Workflow execution is not waiting for user input');
    }

    if (!execution.taskId) {
      throw new BadRequestException('Waiting workflow execution is not attached to a task');
    }

    const contentText = String(input.contentText || '').trim();
    if (!contentText) {
      throw new BadRequestException('User input text is required');
    }

    const task = await this.tasksService.getOrThrow(execution.taskId);
    const waitingNodeExecution = execution.nodeExecutions.find((item) => item.status === 'waiting');

    if (waitingNodeExecution) {
      const nextOutput = this.normalizeJsonObject(waitingNodeExecution.outputJson as JsonObject | undefined);
      await this.prisma.taskWorkflowNodeExecution.update({
        where: { id: waitingNodeExecution.id },
        data: {
          status: 'completed',
          outputJson: {
            ...nextOutput,
            userInput: contentText,
            submittedAt: new Date().toISOString(),
          } as Prisma.InputJsonValue,
          completedAt: new Date(),
        },
      });
    }

    const nextStateJson = this.normalizeJsonObject(execution.stateJson as JsonObject | undefined);
    const previousRequest = this.normalizeJsonObject(nextStateJson.userInputRequest as JsonObject | undefined);

    await this.prisma.taskWorkflowExecution.update({
      where: { id },
      data: {
        status: 'completed',
        waitingReason: null,
        completedAt: new Date(),
        stateJson: {
          ...nextStateJson,
          waitingReason: '',
          userInputRequest: previousRequest,
          userInputResponse: {
            contentText,
            expectedAction: String(input.expectedAction || '').trim() || 'agent_execute',
            submittedAt: new Date().toISOString(),
          },
        } as Prisma.InputJsonValue,
        resultJson: {
          ...this.normalizeJsonObject(execution.resultJson as JsonObject | undefined),
          waitingFor: null,
          userInputAccepted: true,
        } as Prisma.InputJsonValue,
      },
    });

    await this.tasksService.update(task.id, {
      stage: 'execution',
      status: 'active',
      currentStep: 'User input received. Continue execution with the new details.',
      expectedAction: String(input.expectedAction || '').trim() || 'agent_execute',
      resultSummary: contentText.slice(0, 1200),
    });

    const message = await this.messagesService.create({
      branchId: task.branchId,
      role: 'user',
      kind: 'message',
      contentText,
    });

    const run = await this.runsService.create({
      projectId: task.projectId,
      chatId: task.chatId,
      branchId: task.branchId,
      runMode: 'interactive_chat',
    });

    return {
      ok: true,
      executionId: execution.id,
      taskId: task.id,
      messageId: message.id,
      runId: run.id,
    };
  }

  private async ensureExists(id: string) {
    await this.getOrThrow(id);
  }

  private async getExecutionOrThrow(id: string) {
    const execution = await this.prisma.taskWorkflowExecution.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!execution) {
      throw new NotFoundException(`Task workflow execution ${id} not found`);
    }

    return execution;
  }

  private async getNodeExecutionOrThrow(id: string) {
    const execution = await this.prisma.taskWorkflowNodeExecution.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!execution) {
      throw new NotFoundException(`Task workflow node execution ${id} not found`);
    }

    return execution;
  }

  private definitionListInclude() {
    return {
      activeVersion: true,
      project: {
        select: {
          id: true,
          name: true,
          slug: true,
          activeTaskWorkflowDefinitionId: true,
        },
      },
      _count: {
        select: {
          versions: true,
          executions: true,
        },
      },
    } as const;
  }

  private definitionDetailInclude() {
    return {
      activeVersion: true,
      project: {
        select: {
          id: true,
          name: true,
          slug: true,
          activeTaskWorkflowDefinitionId: true,
        },
      },
      versions: {
        orderBy: { versionNo: 'desc' },
      },
      _count: {
        select: {
          executions: true,
        },
      },
    } as const;
  }

  private async upsertDraftVersion(
    definition: Awaited<ReturnType<TaskWorkflowsService['getOrThrow']>>,
    graphJson?: JsonObject,
    topLevelStateMapJson?: JsonObject,
  ) {
    const currentDraft = [...definition.versions]
      .filter((item) => item.status === 'draft')
      .sort((a, b) => b.versionNo - a.versionNo)[0];

    if (currentDraft) {
      await this.prisma.taskWorkflowVersion.update({
        where: { id: currentDraft.id },
        data: {
          ...(graphJson !== undefined
            ? { graphJson: this.normalizeGraphJson(graphJson) as Prisma.InputJsonValue }
            : {}),
          ...(topLevelStateMapJson !== undefined
            ? {
                topLevelStateMapJson: this.normalizeTopLevelStateMapJson(
                  topLevelStateMapJson,
                ) as Prisma.InputJsonValue,
              }
            : {}),
        },
      });
      return;
    }

    const nextVersionNo = (definition.versions[0]?.versionNo || definition.currentVersionNo || 0) + 1;
    const activeVersion = definition.activeVersion;

    await this.prisma.taskWorkflowVersion.create({
      data: {
        definitionId: definition.id,
        versionNo: nextVersionNo,
        status: 'draft',
        graphJson: this.normalizeGraphJson(
          graphJson ?? (activeVersion?.graphJson as JsonObject | undefined),
        ) as Prisma.InputJsonValue,
        topLevelStateMapJson: this.normalizeTopLevelStateMapJson(
          topLevelStateMapJson ?? (activeVersion?.topLevelStateMapJson as JsonObject | undefined),
        ) as Prisma.InputJsonValue,
      },
    });
  }

  private normalizeSlug(value: string) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  private normalizeGraphJson(value?: JsonObject): JsonObject {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const nodes = Array.isArray(value.nodes)
        ? value.nodes
          .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
          .map((item) => ({
            ...item,
            ...(item.config && typeof item.config === 'object' && !Array.isArray(item.config)
              ? { config: item.config }
              : { config: {} }),
          }))
        : [];
      const edges = Array.isArray(value.edges)
        ? value.edges
          .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
          .map((item) => ({
            ...item,
            ...(item.condition && typeof item.condition === 'object' && !Array.isArray(item.condition)
              ? { condition: item.condition }
              : {}),
          }))
        : [];

      return {
        ...value,
        ...(nodes.length ? { nodes } : {}),
        ...(edges.length ? { edges } : {}),
      };
    }

    return {
      version: 1,
      startNodeKey: 'start',
      nodes: [
        {
          key: 'start',
          type: 'start',
          label: 'Start',
        },
        {
          key: 'plan',
          type: 'llm_prompt',
          label: 'Planning',
          stage: 'planning',
        },
        {
          key: 'execute',
          type: 'llm_prompt',
          label: 'Execution',
          stage: 'execution',
          config: {},
        },
        {
          key: 'project-mcp-read',
          type: 'mcp_tool',
          label: 'Optional MCP Tool',
          stage: 'execution',
          config: {
            serverName: '',
            toolName: '',
            arguments: {},
            storeAs: 'mcpResult',
          },
        },
        {
          key: 'user-input',
          type: 'user_input',
          label: 'Wait For User',
          stage: 'blocked',
          config: {
            prompt: 'Please provide the missing input to continue this task.',
            expectedAction: 'user_input_required',
            waitingReason: 'Workflow is waiting for user input.',
            taskStage: 'blocked',
            taskStatus: 'blocked',
          },
        },
        {
          key: 'validation-state',
          type: 'set_task_state',
          label: 'Switch To Validation',
          stage: 'validation',
          config: {},
        },
        {
          key: 'validate',
          type: 'llm_prompt',
          label: 'Validation',
          stage: 'validation',
          config: {},
        },
        {
          key: 'validation-decision',
          type: 'condition',
          label: 'Validation Decision',
          stage: 'validation',
          config: {},
        },
        {
          key: 'execution-state',
          type: 'set_task_state',
          label: 'Return To Execution',
          stage: 'execution',
          config: {},
        },
        {
          key: 'blocked-state',
          type: 'set_task_state',
          label: 'Mark Blocked',
          stage: 'blocked',
          config: {},
        },
        {
          key: 'done-state',
          type: 'set_task_state',
          label: 'Mark Done',
          stage: 'done',
          config: {},
        },
        {
          key: 'finish',
          type: 'finish',
          label: 'Done',
          stage: 'done',
          config: {},
        },
      ],
      edges: [
        { key: 'start-plan', from: 'start', to: 'plan' },
        { key: 'plan-execute', from: 'plan', to: 'execute' },
        { key: 'execute-validation-state', from: 'execute', to: 'validation-state' },
        { key: 'validation-state-validate', from: 'validation-state', to: 'validate' },
        {
          key: 'validate-validation-decision',
          from: 'validate',
          to: 'validation-decision',
        },
        {
          key: 'validation-decision-done-state',
          from: 'validation-decision',
          to: 'done-state',
          condition: {
            op: 'equals',
            path: 'validationResult.verdict',
            value: 'pass',
          },
        },
        {
          key: 'validation-decision-execution-state',
          from: 'validation-decision',
          to: 'execution-state',
          condition: {
            op: 'equals',
            path: 'validationResult.nextStage',
            value: 'execution',
          },
        },
        {
          key: 'validation-decision-blocked-state',
          from: 'validation-decision',
          to: 'blocked-state',
          condition: {
            op: 'equals',
            path: 'validationResult.nextStage',
            value: 'blocked',
          },
        },
        { key: 'done-state-finish', from: 'done-state', to: 'finish' },
      ],
    };
  }

  private normalizeTopLevelStateMapJson(value?: JsonObject): JsonObject {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value;
    }

    return {
      planning: ['start', 'plan'],
      execution: ['execute'],
      validation: ['validate'],
      done: ['finish'],
      blocked: [],
      paused: [],
      failed: [],
    };
  }

  private normalizeJsonObject(value?: JsonObject): JsonObject {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value;
    }

    return {};
  }
}
