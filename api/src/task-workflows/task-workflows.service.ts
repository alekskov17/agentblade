import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateTaskWorkflowDefinitionDto } from '../common/dto/create-task-workflow-definition.dto';
import { CreateTaskWorkflowExecutionDto } from '../common/dto/create-task-workflow-execution.dto';
import { CreateTaskWorkflowNodeExecutionDto } from '../common/dto/create-task-workflow-node-execution.dto';
import { GenerateTaskWorkflowDto } from '../common/dto/generate-task-workflow.dto';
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
type WorkflowGraphNode = Record<string, unknown> & {
  key: string;
  type: string;
  label?: string;
  stage?: string;
  config?: Record<string, unknown>;
};
type WorkflowGraphEdge = Record<string, unknown> & {
  key: string;
  from: string;
  to: string;
  condition?: Record<string, unknown>;
};

const ALLOWED_NODE_TYPES = new Set([
  'start',
  'llm_prompt',
  'validation_stage',
  'condition',
  'set_task_state',
  'mcp_tool',
  'portainer_template_preflight',
  'portainer_deploy_template',
  'portainer_deploy_verify',
  'subagent',
  'agent_loop',
  'llm_router',
  'user_input',
  'wait_condition',
  'finish',
]);

const STAGE_VALUES = new Set(['planning', 'execution', 'validation', 'done', 'blocked', 'paused', 'failed']);
const CONDITION_OPERATORS = new Set(['always', 'exists', 'not_exists', 'equals', 'not_equals', 'truthy', 'falsy', 'in']);
const DEPLOYMENT_PREFLIGHT_READONLY_TOOLS = [
  'describe_adapter',
  'request_json',
  'request_text',
  'list_environments',
  'list_portainer_environments',
  'inspect_environment',
  'list_portainer_stacks',
  'list_portainer_templates',
  'inspect_portainer_template',
  'portainer_swarm_info',
  'list_portainer_services',
  'inspect_portainer_service',
  'list_portainer_nodes',
  'list_images',
  'list_containers',
  'inspect_container',
  'container_logs',
  'list_portainer_tasks',
  'read_file',
  'read_text_file',
  'read_multiple_files',
  'list_directory',
  'list_directory_with_sizes',
  'directory_tree',
  'search_files',
  'get_file_info',
  'list_allowed_directories',
];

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

    const validation = this.validateGeneratedWorkflow(
      draftVersion.graphJson as JsonObject | undefined,
      draftVersion.topLevelStateMapJson as JsonObject | undefined,
    );
    if (!validation.canPublish) {
      throw new BadRequestException(
        `Workflow validation failed: ${validation.issues[0] || 'unknown error'}`,
      );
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

  async generateDynamicWorkflow(input: GenerateTaskWorkflowDto) {
    const taskText = String(input.taskText || '').trim();
    if (!taskText) {
      throw new BadRequestException('taskText is required');
    }

    if (input.projectId) {
      await this.projectsService.exists(input.projectId);
    }

    const mode = this.resolveWorkflowMode(taskText, input.mode, input.generationContext);
    const maxNodes = Math.max(4, Math.min(20, Number(input.maxNodes || 12) || 12));
    const allowedNodeTypes = new Set(
      Array.isArray(input.allowedNodeTypes) && input.allowedNodeTypes.length
        ? input.allowedNodeTypes.map((item) => String(item || '').trim()).filter(Boolean)
        : Array.from(ALLOWED_NODE_TYPES),
    );
    const requireUserApproval = input.requireUserApproval !== false;
    const requireValidationBeforeFinish = input.requireValidationBeforeFinish !== false;

    const generation = this.buildGeneratedWorkflow({
      mode,
      taskText,
      maxNodes,
      allowedNodeTypes,
      requireUserApproval,
      requireValidationBeforeFinish,
      workflowName: String(input.workflowName || '').trim(),
      workflowSlug: String(input.workflowSlug || '').trim(),
      description: String(input.description || '').trim(),
    });

    const validation = this.validateGeneratedWorkflow(
      generation.graphJson,
      generation.topLevelStateMapJson,
    );

    return {
      ...generation,
      validation,
    };
  }

  private resolveWorkflowMode(
    taskText: string,
    requestedMode?: string,
    generationContext?: Record<string, unknown>,
  ) {
    const explicitMode = String(requestedMode || generationContext?.mode || generationContext?.workflowMode || '')
      .trim()
      .toLowerCase();
    if (explicitMode === 'routing') {
      return 'routing';
    }
    if (explicitMode === 'deployment') {
      return 'deployment';
    }
    if (explicitMode === 'diagnostics') {
      return 'diagnostics';
    }
    if (explicitMode === 'general') {
      return 'general';
    }

    return this.detectWorkflowMode(taskText);
  }

  validateGeneratedWorkflow(graphJson?: JsonObject, topLevelStateMapJson?: JsonObject) {
    const normalizedGraph = this.normalizeGraphJson(graphJson);
    const nodes = Array.isArray(normalizedGraph.nodes) ? normalizedGraph.nodes as WorkflowGraphNode[] : [];
    const edges = Array.isArray(normalizedGraph.edges) ? normalizedGraph.edges as WorkflowGraphEdge[] : [];
    const normalizedStateMap = topLevelStateMapJson
      ? this.normalizeTopLevelStateMapJson(topLevelStateMapJson)
      : this.buildStateMap(nodes);
    const issues: string[] = [];
    const nodeMap = new Map<string, WorkflowGraphNode>();
    const outgoingMap = new Map<string, WorkflowGraphEdge[]>();

    if (!nodes.length) issues.push('Graph must contain at least one node.');
    if (!edges.length) issues.push('Graph must contain at least one edge.');

    for (const node of nodes) {
      const key = String(node.key || '').trim();
      const type = String(node.type || '').trim();
      if (!key) {
        issues.push('Every node must have a non-empty key.');
        continue;
      }
      if (nodeMap.has(key)) {
        issues.push(`Duplicate node key "${key}".`);
      }
      nodeMap.set(key, node);

      if (!ALLOWED_NODE_TYPES.has(type)) {
        issues.push(`Unsupported node type "${type}" on node "${key}".`);
      }

      const stage = String(node.stage || '').trim();
      if (stage && !STAGE_VALUES.has(stage)) {
        issues.push(`Unsupported stage "${stage}" on node "${key}".`);
      }

      if (type === 'start' && key !== normalizedGraph.startNodeKey) {
        issues.push(`Start node "${key}" must match startNodeKey "${normalizedGraph.startNodeKey}".`);
      }
      if (type === 'finish' && outgoingMap.get(key)?.length) {
        issues.push(`Finish node "${key}" cannot have outgoing edges.`);
      }
      if (type === 'llm_router') {
        const routes = Array.isArray(node.config?.routes) ? node.config.routes : [];
        if (!routes.length) {
          issues.push(`llm_router node "${key}" must define config.routes.`);
        }
      }
      if (type === 'agent_loop') {
        const prompt = String(node.config?.systemPrompt || '').trim();
        if (!prompt) {
          issues.push(`agent_loop node "${key}" requires config.systemPrompt.`);
        }
      }
      if (type === 'portainer_template_preflight') {
        const templateSearch = String(node.config?.templateSearch || '').trim();
        const templateId = Number(node.config?.templateId);
        const stackName = String(node.config?.stackName || '').trim();
        if (!templateSearch && (!Number.isFinite(templateId) || templateId <= 0)) {
          issues.push(`portainer_template_preflight node "${key}" requires config.templateSearch or config.templateId.`);
        }
        if (!stackName) {
          issues.push(`portainer_template_preflight node "${key}" requires config.stackName.`);
        }
      }
      if (type === 'portainer_deploy_template') {
        const storeFrom = String(node.config?.storeFrom || 'portainerDeployState').trim();
        if (!storeFrom) {
          issues.push(`portainer_deploy_template node "${key}" requires config.storeFrom.`);
        }
      }
      if (type === 'user_input') {
        const prompt = String(node.config?.prompt || '').trim();
        if (!prompt) {
          issues.push(`user_input node "${key}" requires config.prompt.`);
        }
      }
    }

    if (!nodeMap.has(String(normalizedGraph.startNodeKey || '').trim())) {
      issues.push(`startNodeKey "${normalizedGraph.startNodeKey}" does not exist.`);
    }

    const edgeKeys = new Set<string>();
    for (const edge of edges) {
      const key = String(edge.key || '').trim();
      const from = String(edge.from || '').trim();
      const to = String(edge.to || '').trim();
      if (!key) {
        issues.push(`Edge ${from || '?'} -> ${to || '?'} is missing key.`);
      } else if (edgeKeys.has(key)) {
        issues.push(`Duplicate edge key "${key}".`);
      } else {
        edgeKeys.add(key);
      }
      if (!nodeMap.has(from)) issues.push(`Edge "${key}" references missing source node "${from}".`);
      if (!nodeMap.has(to)) issues.push(`Edge "${key}" references missing target node "${to}".`);
      if (!outgoingMap.has(from)) outgoingMap.set(from, []);
      outgoingMap.get(from)!.push(edge);

      if (edge.condition && typeof edge.condition === 'object') {
        const op = String(edge.condition.op || 'always').trim().toLowerCase();
        if (!CONDITION_OPERATORS.has(op)) {
          issues.push(`Unsupported edge operator "${op}" on edge "${key}".`);
        }
      }
    }

    const startNode = nodeMap.get(String(normalizedGraph.startNodeKey || '').trim());
    if (startNode) {
      const visited = new Set<string>();
      const queue = [startNode.key];
      while (queue.length) {
        const current = queue.shift()!;
        if (visited.has(current)) continue;
        visited.add(current);
        for (const edge of outgoingMap.get(current) || []) {
          if (!visited.has(edge.to)) queue.push(edge.to);
        }
      }

      const unreachableNodes = nodes
        .map((node) => String(node.key || '').trim())
        .filter((key) => key && !visited.has(key));
      for (const key of unreachableNodes) {
        issues.push(`Node "${key}" is unreachable from startNodeKey.`);
      }

      const finishNodes = nodes.filter((node) => String(node.type || '').trim() === 'finish');
      if (!finishNodes.length) {
        issues.push('Graph must contain at least one finish node.');
      } else if (!finishNodes.some((node) => visited.has(String(node.key || '').trim()))) {
        issues.push('No reachable finish node found from startNodeKey.');
      }
    }

    for (const node of nodes) {
      const key = String(node.key || '').trim();
      const type = String(node.type || '').trim();
      const outgoing = outgoingMap.get(key) || [];
      if (type !== 'finish' && !outgoing.length) {
        issues.push(`Node "${key}" has no outgoing edges.`);
      }
      if (type === 'llm_router') {
        const routes = Array.isArray(node.config?.routes) ? node.config.routes : [];
        for (const route of routes) {
          const edgeKey = String((route as Record<string, unknown>)?.edgeKey || '').trim();
          if (!edgeKey) {
            issues.push(`llm_router node "${key}" has route without edgeKey.`);
            continue;
          }
          const matched = outgoing.some((edge) => String(edge.key || '').trim() === edgeKey);
          if (!matched) {
            issues.push(`llm_router node "${key}" route "${edgeKey}" has no matching outgoing edge.`);
          }
        }
      }
    }

    for (const [stage, nodeKeys] of Object.entries(normalizedStateMap)) {
      if (!Array.isArray(nodeKeys)) {
        issues.push(`State map stage "${stage}" must be an array.`);
        continue;
      }
      for (const nodeKey of nodeKeys) {
        if (!nodeMap.has(String(nodeKey || '').trim())) {
          issues.push(`State map stage "${stage}" references missing node "${String(nodeKey || '')}".`);
        }
      }
    }

    return {
      canPublish: issues.length === 0,
      issueCount: issues.length,
      issues,
      normalizedGraphJson: normalizedGraph,
      normalizedTopLevelStateMapJson: normalizedStateMap,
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

  private detectWorkflowMode(taskText: string) {
    const normalized = taskText.toLowerCase();
    if (
      /docker|container|compose|bitrix|nginx|php-fpm|mysql|postgres|redis|server|deploy|разверн|контейнер|порт/.test(
        normalized,
      )
    ) {
      return 'deployment';
    }

    if (/investigate|debug|diagnos|repair|fix|ошибк|почин|исправ|лог/.test(normalized)) {
      return 'diagnostics';
    }

    return 'general';
  }

  private buildGeneratedWorkflow(params: {
    mode: string;
    taskText: string;
    maxNodes: number;
    allowedNodeTypes: Set<string>;
    requireUserApproval: boolean;
    requireValidationBeforeFinish: boolean;
    workflowName: string;
    workflowSlug: string;
    description: string;
  }) {
    const baseName = params.workflowName || this.deriveWorkflowName(params.taskText, params.mode);
    const baseSlug = this.normalizeSlug(params.workflowSlug || baseName);
    const description = params.description || `Generated workflow for: ${params.taskText.slice(0, 180)}`;

    const generator = params.mode === 'deployment'
      ? this.buildDeploymentTemplate(params)
      : params.mode === 'diagnostics'
        ? this.buildDiagnosticsTemplate(params)
        : params.mode === 'routing'
          ? this.buildRoutingTemplate(params)
        : this.buildGeneralTemplate(params);

    return {
      workflowName: baseName,
      workflowSlug: baseSlug,
      description,
      generationMode: params.mode,
      generationSummary: generator.summary,
      graphJson: generator.graphJson,
      topLevelStateMapJson: generator.topLevelStateMapJson,
      rationale: generator.rationale,
    };
  }

  private deriveWorkflowName(taskText: string, mode: string) {
    const clean = taskText
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    const prefix = mode === 'deployment'
      ? 'Dynamic Deploy Workflow'
      : mode === 'diagnostics'
        ? 'Dynamic Diagnostics Workflow'
        : mode === 'routing'
          ? 'Task Routing Workflow'
        : 'Dynamic Task Workflow';
    return clean ? `${prefix}: ${clean}` : prefix;
  }

  private buildRoutingTemplate(params: {
    taskText: string;
    requireUserApproval: boolean;
    requireValidationBeforeFinish: boolean;
  }) {
    const nodes: WorkflowGraphNode[] = [
      { key: 'start', type: 'start', label: 'Start', stage: 'execution', config: {} },
      {
        key: 'route_task',
        type: 'llm_router',
        label: 'Route Task Type',
        stage: 'execution',
        config: {
          prompt:
            'Classify the user request into the smallest execution lane. Choose project knowledge for RAG-backed project questions, external research for current public information, file action for create/update/save requests, deployment for infra/container work, diagnostics for debugging/repair, general execution for everything else, and clarification only when critical details are missing. If the request clearly combines multiple operation families such as fetch/search plus file write/update, choose general execution because runtime decomposition is required.',
          storeAs: 'routingDecision',
          routes: [
            {
              edgeKey: 'route_project_knowledge',
              label: 'Project Knowledge',
              description: 'Questions about project docs, indexed knowledge, codebase context, or internal project facts.',
            },
            {
              edgeKey: 'route_external_research',
              label: 'External Research',
              description: 'Requests that need current public internet information, web search, or external references.',
            },
            {
              edgeKey: 'route_file_action',
              label: 'File Action',
              description: 'Create file, update file, save text, write report, or modify project files.',
            },
            {
              edgeKey: 'route_deployment',
              label: 'Deployment',
              description: 'Deploy, container, Docker, infrastructure, server, environment, or Portainer-like tasks.',
            },
            {
              edgeKey: 'route_diagnostics',
              label: 'Diagnostics',
              description: 'Debugging, failure investigation, logs, repair, or issue triage.',
            },
            {
              edgeKey: 'route_general',
              label: 'General Execution',
              description: 'Normal execution path when no special lane is required.',
            },
            {
              edgeKey: 'route_clarification',
              label: 'Clarification',
              description: 'Critical details are missing, ambiguous, or the request is incomplete.',
            },
          ],
        },
      },
      {
        key: 'project_knowledge_state',
        type: 'set_task_state',
        label: 'Route To Project Knowledge',
        stage: 'execution',
        config: {
          taskStage: 'execution',
          taskStatus: 'active',
          currentStep: 'Route the request through the project-knowledge lane with RAG-first execution.',
          expectedAction: 'agent_execute_project_knowledge',
        },
      },
      {
        key: 'external_research_state',
        type: 'set_task_state',
        label: 'Route To External Research',
        stage: 'execution',
        config: {
          taskStage: 'execution',
          taskStatus: 'active',
          currentStep: 'Route the request through the external-research lane with web-search support.',
          expectedAction: 'agent_execute_external_research',
        },
      },
      {
        key: 'file_action_state',
        type: 'set_task_state',
        label: 'Route To File Action',
        stage: 'execution',
        config: {
          taskStage: 'execution',
          taskStatus: 'active',
          currentStep: 'Route the request through the file-action lane with filesystem tool execution.',
          expectedAction: 'agent_execute_file_action',
        },
      },
      {
        key: 'deployment_state',
        type: 'set_task_state',
        label: 'Route To Deployment',
        stage: 'execution',
        config: {
          taskStage: 'execution',
          taskStatus: 'active',
          currentStep: 'Route the request through the deployment lane.',
          expectedAction: 'agent_execute_deployment',
        },
      },
      {
        key: 'diagnostics_state',
        type: 'set_task_state',
        label: 'Route To Diagnostics',
        stage: 'execution',
        config: {
          taskStage: 'execution',
          taskStatus: 'active',
          currentStep: 'Route the request through the diagnostics lane.',
          expectedAction: 'agent_execute_diagnostics',
        },
      },
      {
        key: 'general_state',
        type: 'set_task_state',
        label: 'Route To General Execution',
        stage: 'execution',
        config: {
          taskStage: 'execution',
          taskStatus: 'active',
          currentStep: 'Route the request through the general execution lane.',
          expectedAction: 'agent_execute_general',
        },
      },
      {
        key: 'clarification_state',
        type: 'set_task_state',
        label: 'Route To Clarification',
        stage: 'blocked',
        config: {
          taskStage: 'blocked',
          taskStatus: 'blocked',
          currentStep: 'The request is missing critical details and needs a short clarification.',
          expectedAction: 'user_provide_clarification',
        },
      },
      { key: 'finish', type: 'finish', label: 'Routing Complete', stage: 'done', config: {} },
    ];

    const edges: WorkflowGraphEdge[] = [
      { key: 'start-route_task', from: 'start', to: 'route_task' },
      { key: 'route_project_knowledge', from: 'route_task', to: 'project_knowledge_state' },
      { key: 'route_external_research', from: 'route_task', to: 'external_research_state' },
      { key: 'route_file_action', from: 'route_task', to: 'file_action_state' },
      { key: 'route_deployment', from: 'route_task', to: 'deployment_state' },
      { key: 'route_diagnostics', from: 'route_task', to: 'diagnostics_state' },
      { key: 'route_general', from: 'route_task', to: 'general_state' },
      { key: 'route_clarification', from: 'route_task', to: 'clarification_state' },
      { key: 'project_knowledge_state-finish', from: 'project_knowledge_state', to: 'finish' },
      { key: 'external_research_state-finish', from: 'external_research_state', to: 'finish' },
      { key: 'file_action_state-finish', from: 'file_action_state', to: 'finish' },
      { key: 'deployment_state-finish', from: 'deployment_state', to: 'finish' },
      { key: 'diagnostics_state-finish', from: 'diagnostics_state', to: 'finish' },
      { key: 'general_state-finish', from: 'general_state', to: 'finish' },
      { key: 'clarification_state-finish', from: 'clarification_state', to: 'finish' },
    ];

    return {
      summary: 'Routing-first workflow that classifies task type and stores the execution lane for the runtime.',
      rationale:
        'This template keeps visual workflow responsibility narrow: determine task class, persist the routing decision, and leave real execution to the agent/runtime layer.',
      graphJson: { version: 1, startNodeKey: 'start', nodes, edges },
      topLevelStateMapJson: this.buildStateMap(nodes),
    };
  }

  private deriveDeploymentTemplateHints(taskText: string) {
    const text = String(taskText || '').trim();
    const normalized = text.toLowerCase();
    const templateSearch = normalized.includes('bitrix') || normalized.includes('битрикс')
      ? 'bitrix'
      : normalized.includes('wordpress')
        ? 'wordpress'
        : normalized.includes('traefik')
          ? 'traefik'
          : 'app';
    const stackName = this.normalizeSlug(
      normalized.includes('bitrix') || normalized.includes('битрикс')
        ? 'bitrix-server'
        : templateSearch,
    );

    return {
      templateSearch,
      stackName: stackName || 'app-stack',
    };
  }

  private buildGeneralTemplate(params: {
    taskText: string;
    requireUserApproval: boolean;
    requireValidationBeforeFinish: boolean;
  }) {
    const nodes: WorkflowGraphNode[] = [
      { key: 'start', type: 'start', label: 'Start', stage: 'planning', config: {} },
      {
        key: 'plan',
        type: 'agent_loop',
        label: 'Plan And Scope',
        stage: 'planning',
        config: {
          systemPrompt:
            'Analyse the task, inspect available tools, produce a short actionable plan, and gather missing runtime facts before execution. Do not perform destructive changes yet.',
          maxIterations: 3,
        },
      },
    ];
    const edges: WorkflowGraphEdge[] = [{ key: 'start-plan', from: 'start', to: 'plan' }];

    if (params.requireUserApproval) {
      nodes.push({
        key: 'approval',
        type: 'user_input',
        label: 'Wait For Approval',
        stage: 'blocked',
        config: {
          prompt:
            'Review the proposed workflow plan. Reply with approval or provide corrections before execution continues.',
          expectedAction: 'approve_dynamic_workflow',
          waitingReason: 'Dynamic workflow requires approval before execution.',
          taskStage: 'blocked',
          taskStatus: 'blocked',
        },
      });
      edges.push({ key: 'plan-approval', from: 'plan', to: 'approval' });
    }

    nodes.push({
      key: 'execute',
      type: 'agent_loop',
      label: 'Execute Task',
      stage: 'execution',
      config: {
        systemPrompt:
          'Execute the approved plan step by step. Use tools directly when needed and keep changes aligned with the task requirements.',
        maxIterations: 6,
      },
    });
    edges.push({
      key: params.requireUserApproval ? 'approval-execute' : 'plan-execute',
      from: params.requireUserApproval ? 'approval' : 'plan',
      to: 'execute',
    });

    const validationNodes = this.buildValidationTail(params.requireValidationBeforeFinish);
    nodes.push(...validationNodes.nodes);
    edges.push(...validationNodes.edges('execute'));

    return {
      summary: 'General dynamic workflow with planning, optional approval, execution, and validation.',
      rationale:
        'This template keeps the generated workflow narrow: one planning loop, one execution loop, and a validation tail to keep results reviewable.',
      graphJson: { version: 1, startNodeKey: 'start', nodes, edges },
      topLevelStateMapJson: this.buildStateMap(nodes),
    };
  }

  private buildDeploymentTemplate(params: {
    taskText: string;
    requireUserApproval: boolean;
    requireValidationBeforeFinish: boolean;
  }) {
    const deploymentHints = this.deriveDeploymentTemplateHints(params.taskText);
    const nodes: WorkflowGraphNode[] = [
      { key: 'start', type: 'start', label: 'Start', stage: 'planning', config: {} },
      {
        key: 'route_task',
        type: 'llm_router',
        label: 'Route Request',
        stage: 'planning',
        config: {
          prompt:
            'Choose whether the task can go through a container deployment path or should fall back to a generic execution path.',
          storeAs: 'routingDecision',
          routes: [
            {
              edgeKey: 'route_deploy',
              label: 'Deployment Path',
              description: 'The task is about deploying containers, preparing Docker assets, or provisioning a server stack.',
            },
            {
              edgeKey: 'route_general',
              label: 'General Path',
              description: 'The task is not primarily a container deployment and should use a generic execution flow.',
            },
          ],
        },
      },
      {
        key: 'understand_request',
        type: 'llm_prompt',
        label: 'Understand Request',
        stage: 'planning',
        config: {
          prompt:
            'Understand the deployment request and produce a concise plan for the user. Do not call tools. Do not create stacks, update containers, write files, or perform runtime checks. State that deterministic Portainer preflight will verify template, environment, swarm mode, networks, stack conflicts, and variables next.',
          continueInPrelude: true,
          storeAs: 'deploymentPlan',
        },
      },
      {
        key: 'portainer_preflight',
        type: 'portainer_template_preflight',
        label: 'Portainer Template Preflight',
        stage: 'planning',
        config: {
          serverName: 'adapter-portainer-local',
          environmentId: '1',
          templateSource: 'custom',
          templateSearch: deploymentHints.templateSearch,
          stackName: deploymentHints.stackName,
          mode: 'auto',
          requiredNetworks: ['traefik-public'],
          variablesJson: {},
          storeAs: 'portainerDeployState',
        },
      },
      {
        key: 'preflight_blocked',
        type: 'set_task_state',
        label: 'Block On Preflight Failure',
        stage: 'blocked',
        config: {
          taskStage: 'blocked',
          taskStatus: 'blocked',
          currentStep: 'Portainer preflight failed: missing required template variables. Review portainerDeployState.issues before deployment.',
          expectedAction: 'provide_portainer_template_variables',
        },
      },
    ];
    const edges: WorkflowGraphEdge[] = [
      { key: 'start-route', from: 'start', to: 'route_task' },
      { key: 'route_deploy', from: 'route_task', to: 'understand_request' },
      { key: 'understand_request-portainer_preflight', from: 'understand_request', to: 'portainer_preflight' },
      {
        key: 'portainer_preflight-blocked',
        from: 'portainer_preflight',
        to: 'preflight_blocked',
        condition: { op: 'falsy', path: 'portainerDeployState.canDeploy' },
      },
    ];

    if (params.requireUserApproval) {
      nodes.push({
        key: 'approval',
        type: 'user_input',
        label: 'Approve Deploy Plan',
        stage: 'blocked',
        config: {
          prompt:
            'Review the deterministic Portainer preflight result before deployment. Check selected environment, template, stack name, create/update mode, swarm mode, external networks, and variablesJson. Approve or provide corrections.',
          expectedAction: 'approve_deploy_plan',
          waitingReason: 'Deployment plan requires user approval.',
          taskStage: 'blocked',
          taskStatus: 'blocked',
        },
      });
      edges.push({
        key: 'portainer_preflight-approval',
        from: 'portainer_preflight',
        to: 'approval',
        condition: { op: 'truthy', path: 'portainerDeployState.canDeploy' },
      });
    } else {
      edges.push({
        key: 'portainer_preflight-deploy_template',
        from: 'portainer_preflight',
        to: 'deploy_template',
        condition: { op: 'truthy', path: 'portainerDeployState.canDeploy' },
      });
    }

    nodes.push(
      {
        key: 'deploy_template',
        type: 'portainer_deploy_template',
        label: 'Deploy Portainer Template',
        stage: 'execution',
        config: {
          storeFrom: 'portainerDeployState',
          storeAs: 'portainerDeployResult',
        },
      },
      {
        key: 'verify_deploy',
        type: 'portainer_deploy_verify',
        label: 'Verify Portainer Deployment',
        stage: 'execution',
        config: {
          preflightStore: 'portainerDeployState',
          deployStore: 'portainerDeployResult',
          storeAs: 'portainerDeployVerification',
        },
      },
      {
        key: 'deploy_blocked',
        type: 'set_task_state',
        label: 'Block On Deploy Failure',
        stage: 'blocked',
        config: {
          taskStage: 'blocked',
          taskStatus: 'blocked',
          currentStep: 'Portainer deploy or verification failed. Review portainerDeployResult and portainerDeployVerification.',
        },
      },
    );
    if (params.requireUserApproval) {
      edges.push({
        key: 'approval-deploy_template',
        from: 'approval',
        to: 'deploy_template',
      });
    }
    edges.push({
      key: 'deploy_template-verify_deploy',
      from: 'deploy_template',
      to: 'verify_deploy',
      condition: { op: 'truthy', path: 'portainerDeployResult.ok' },
    });
    edges.push({
      key: 'deploy_template-blocked',
      from: 'deploy_template',
      to: 'deploy_blocked',
      condition: { op: 'falsy', path: 'portainerDeployResult.ok' },
    });
    edges.push({
      key: 'verify_deploy-blocked',
      from: 'verify_deploy',
      to: 'deploy_blocked',
      condition: { op: 'falsy', path: 'portainerDeployVerification.ok' },
    });
    edges.push({ key: 'preflight_blocked-finish', from: 'preflight_blocked', to: 'finish' });
    edges.push({ key: 'deploy_blocked-finish', from: 'deploy_blocked', to: 'finish' });

    const validationNodes = this.buildValidationTail(params.requireValidationBeforeFinish, {
      remediationLabel: 'Fix Deployment',
      remediationPrompt:
        'Investigate validation failures, inspect logs and health checks, apply the smallest safe fix, and prepare the stack for another validation attempt.',
    });
    nodes.push(...validationNodes.nodes);
    const verifySuccessEdges = validationNodes.edges('verify_deploy');
    edges.push(
      ...verifySuccessEdges.map((edge, index) => index === 0
        ? {
            ...edge,
            condition: { op: 'truthy', path: 'portainerDeployVerification.ok' },
          }
        : edge),
    );

    nodes.push({
      key: 'general_execute',
      type: 'agent_loop',
      label: 'General Execution',
      stage: 'execution',
      config: {
        systemPrompt:
          'Execute the task directly when it does not require the deployment path. Keep the workflow compact and tool-driven.',
        maxIterations: 5,
      },
    });
    edges.push({ key: 'route_general', from: 'route_task', to: 'general_execute' });
    if (params.requireValidationBeforeFinish) {
      edges.push({
        key: 'general_execute-validation_state',
        from: 'general_execute',
        to: 'validation_state',
      });
    } else {
      edges.push({
        key: 'general_execute-finish',
        from: 'general_execute',
        to: 'finish',
      });
    }

    return {
      summary:
        'Deployment-oriented generated workflow with routing, model-assisted understanding, deterministic Portainer preflight, approval, deterministic deploy, verification, validation, and remediation.',
      rationale:
        'Container and Bitrix-like tasks fail when planning, approval, stack identity, startup, and verification are mixed in one model loop. This graph lets the model prepare context, while Portainer node transitions enforce stackId, template, network, deploy, and verification rules.',
      graphJson: { version: 1, startNodeKey: 'start', nodes, edges },
      topLevelStateMapJson: this.buildStateMap(nodes),
    };
  }

  private buildDiagnosticsTemplate(params: {
    requireUserApproval: boolean;
    requireValidationBeforeFinish: boolean;
  }) {
    const nodes: WorkflowGraphNode[] = [
      { key: 'start', type: 'start', label: 'Start', stage: 'planning', config: {} },
      {
        key: 'inspect',
        type: 'agent_loop',
        label: 'Inspect Failure',
        stage: 'planning',
        config: {
          systemPrompt:
            'Inspect the failing system, collect logs, determine likely root causes, and outline the most probable repair sequence.',
          maxIterations: 4,
        },
      },
    ];
    const edges: WorkflowGraphEdge[] = [{ key: 'start-inspect', from: 'start', to: 'inspect' }];

    if (params.requireUserApproval) {
      nodes.push({
        key: 'approval',
        type: 'user_input',
        label: 'Approve Repair Plan',
        stage: 'blocked',
        config: {
          prompt: 'Review the repair plan and approve before fixes are applied.',
          expectedAction: 'approve_repair_plan',
          waitingReason: 'Diagnostics workflow is waiting for approval.',
          taskStage: 'blocked',
          taskStatus: 'blocked',
        },
      });
      edges.push({ key: 'inspect-approval', from: 'inspect', to: 'approval' });
    }

    nodes.push({
      key: 'repair',
      type: 'agent_loop',
      label: 'Repair System',
      stage: 'execution',
      config: {
        systemPrompt:
          'Apply the approved repair steps carefully, verify each fix with tools, and keep changes minimal and reversible where possible.',
        maxIterations: 5,
      },
    });
    edges.push({
      key: params.requireUserApproval ? 'approval-repair' : 'inspect-repair',
      from: params.requireUserApproval ? 'approval' : 'inspect',
      to: 'repair',
    });

    const validationNodes = this.buildValidationTail(params.requireValidationBeforeFinish);
    nodes.push(...validationNodes.nodes);
    edges.push(...validationNodes.edges('repair'));

    return {
      summary: 'Diagnostics workflow with inspection, optional approval, repair, and validation.',
      rationale:
        'Repair tasks need an initial evidence-gathering loop before modifications, then a separate repair loop and a validation tail.',
      graphJson: { version: 1, startNodeKey: 'start', nodes, edges },
      topLevelStateMapJson: this.buildStateMap(nodes),
    };
  }

  private buildValidationTail(
    requireValidationBeforeFinish: boolean,
    remediation?: { remediationLabel: string; remediationPrompt: string },
  ) {
    const nodes: WorkflowGraphNode[] = [];
    const edgeFactory = (fromKey: string, suffix = '') => {
      const edgePrefix = suffix ? `${suffix}_` : '';
      if (!requireValidationBeforeFinish) {
        return [{ key: `${edgePrefix}${fromKey}-finish`, from: fromKey, to: 'finish' } as WorkflowGraphEdge];
      }
      return [
        { key: `${edgePrefix}${fromKey}-validation_state`, from: fromKey, to: 'validation_state' } as WorkflowGraphEdge,
      ];
    };

    if (!requireValidationBeforeFinish) {
      nodes.push({ key: 'finish', type: 'finish', label: 'Done', stage: 'done', config: {} });
      return { nodes, edges: edgeFactory };
    }

    nodes.push(
      {
        key: 'validation_state',
        type: 'set_task_state',
        label: 'Set Validation Stage',
        stage: 'validation',
        config: {
          taskStage: 'validation',
          taskStatus: 'active',
          currentStep: 'Validate execution result.',
        },
      },
      {
        key: 'validate',
        type: 'validation_stage',
        label: 'Validate Result',
        stage: 'validation',
        config: {
          prompt:
            'Validate the produced result against the task requirements. Return pass/fail and decide whether the workflow should continue execution, block, or finish.',
        },
      },
      {
        key: 'validation_decision',
        type: 'condition',
        label: 'Validation Decision',
        stage: 'validation',
        config: {
          path: 'validationResult.nextStage',
          operator: 'exists',
        },
      },
      {
        key: 'done_state',
        type: 'set_task_state',
        label: 'Mark Done',
        stage: 'done',
        config: {
          taskStage: 'done',
          taskStatus: 'done',
          currentStep: 'Workflow completed successfully.',
        },
      },
      {
        key: 'blocked_state',
        type: 'set_task_state',
        label: 'Mark Blocked',
        stage: 'blocked',
        config: {
          taskStage: 'blocked',
          taskStatus: 'blocked',
          currentStep: 'Validation blocked further progress.',
        },
      },
      { key: 'finish', type: 'finish', label: 'Done', stage: 'done', config: {} },
    );

    if (remediation) {
      nodes.push({
        key: 'remediate',
        type: 'agent_loop',
        label: remediation.remediationLabel,
        stage: 'execution',
        config: {
          systemPrompt: remediation.remediationPrompt,
          maxIterations: 4,
        },
      });
    }

    const edges = (fromKey: string, suffix = ''): WorkflowGraphEdge[] => {
      const edgePrefix = suffix ? `${suffix}_` : '';
      const result: WorkflowGraphEdge[] = [
        { key: `${edgePrefix}${fromKey}-validation_state`, from: fromKey, to: 'validation_state' },
        { key: `${edgePrefix}validation_state-validate`, from: 'validation_state', to: 'validate' },
        { key: `${edgePrefix}validate-validation_decision`, from: 'validate', to: 'validation_decision' },
        {
          key: `${edgePrefix}validation_decision-done_state`,
          from: 'validation_decision',
          to: 'done_state',
          condition: { op: 'equals', path: 'validationResult.verdict', value: 'pass' },
        },
        { key: `${edgePrefix}done_state-finish`, from: 'done_state', to: 'finish' },
      ];
      if (remediation) {
        result.push({
          key: `${edgePrefix}validation_decision-remediate`,
          from: 'validation_decision',
          to: 'remediate',
          condition: { op: 'equals', path: 'validationResult.nextStage', value: 'execution' },
        });
        result.push({
          key: `${edgePrefix}validation_decision-blocked_state`,
          from: 'validation_decision',
          to: 'blocked_state',
          condition: { op: 'equals', path: 'validationResult.nextStage', value: 'blocked' },
        });
        result.push({
          key: `${edgePrefix}remediate-validation_state`,
          from: 'remediate',
          to: 'validation_state',
        });
        result.push({
          key: `${edgePrefix}blocked_state-finish`,
          from: 'blocked_state',
          to: 'finish',
        });
      } else {
        result.push({
          key: `${edgePrefix}validation_decision-blocked_state`,
          from: 'validation_decision',
          to: 'blocked_state',
          condition: { op: 'equals', path: 'validationResult.nextStage', value: 'blocked' },
        });
        result.push({
          key: `${edgePrefix}validation_decision-finish_fallback`,
          from: 'validation_decision',
          to: 'finish',
          condition: { op: 'equals', path: 'validationResult.nextStage', value: 'done' },
        });
      }
      return result;
    };

    return { nodes, edges };
  }

  private buildStateMap(nodes: WorkflowGraphNode[]) {
    const stateMap: Record<string, string[]> = {
      planning: [],
      execution: [],
      validation: [],
      done: [],
      blocked: [],
      paused: [],
      failed: [],
    };

    for (const node of nodes) {
      const stage = String(node.stage || '').trim();
      if (stage && Array.isArray(stateMap[stage])) {
        stateMap[stage].push(String(node.key || '').trim());
      }
    }

    return stateMap;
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
