import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { promises as fs } from 'fs';
import * as path from 'path';
import { CreateProjectDto } from '../common/dto/create-project.dto';
import { UpdateProjectMemoryDto } from '../common/dto/update-project-memory.dto';
import { UpdateProjectSettingsDto } from '../common/dto/update-project-settings.dto';
import { normalizeProjectMcpServers, ProjectMcpServerConfig } from '../mcp/mcp-config';
import { PrismaService } from '../prisma/prisma.service';

type WorkspaceTreeNode = {
  name: string;
  path: string;
  type: 'file' | 'directory';
  children?: WorkspaceTreeNode[];
};

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  private resolveProjectWorkspaceRoot(project: {
    slug: string;
    workspace?: { rootPath?: string | null } | null;
    projectMemory?: { preferencesJson?: unknown } | null;
  }): string {
    const workspaceRoot = process.env.WORKSPACE_ROOT || '/workspaces';
    const preferences = (project.projectMemory?.preferencesJson ?? {}) as Record<string, unknown>;
    const mcpServers = normalizeProjectMcpServers(
      preferences.mcpServersManual ?? preferences.mcpServers,
    );

    const filesystemServer = mcpServers.find(
      (server) => server.enabled && server.name.toLowerCase() === 'filesystem',
    );

    const filesystemPath = this.pickFilesystemRoot(filesystemServer);
    if (filesystemPath) {
      return path.resolve(filesystemPath);
    }

    const configuredRoot = project.workspace?.rootPath?.trim();
    if (configuredRoot) {
      return path.resolve(configuredRoot);
    }

    return path.resolve(path.join(workspaceRoot, project.slug));
  }

  private pickFilesystemRoot(server?: ProjectMcpServerConfig): string | null {
    if (!server) {
      return null;
    }

    const cwd = server.cwd?.trim();
    if (cwd && path.isAbsolute(cwd)) {
      return cwd;
    }

    const firstArg = server.args?.[0]?.trim();
    if (firstArg && path.isAbsolute(firstArg)) {
      return firstArg;
    }

    return null;
  }

  async list() {
    const projects = await this.prisma.project.findMany({
      include: {
        workspace: true,
        projectMemory: true,
        userProfile: true,
        activeTaskWorkflowDefinition: {
          include: {
            activeVersion: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const withProfiles = await this.ensureUserProfilesForProjects(projects);
    return withProfiles.map((p) => this.injectSystemMcpServers(p));
  }

  create(input: CreateProjectDto) {
    const defaultUserProfile = this.buildDefaultUserProfile(input.name);

    return this.prisma.project.create({
      data: {
        name: input.name,
        slug: input.slug,
        description: input.description ?? '',
        defaultModel: 'gpt-4.1-mini',
        defaultTemperature: new Prisma.Decimal(1),
        defaultMaxTokens: 4000,
        defaultSystemPrompt: '',
        defaultContextStrategy: 'full_history',
        defaultRecentMessagesLimit: 12,
        enableContextCompression: false,
        uncompressedMessagesCount: 4,
        policyMode: 'workspace_edit_with_confirmation',
        workspace: {
          create: {
            storageDriver: 'docker_volume',
            runtimeProfile: 'workspace-edit',
            status: 'ready',
          },
        },
        userProfile: {
          create: {
            name: defaultUserProfile.name,
            description: defaultUserProfile.description,
            identityJson: defaultUserProfile.identityJson as Prisma.InputJsonValue,
            preferencesJson: defaultUserProfile.preferencesJson as Prisma.InputJsonValue,
            constraintsJson: defaultUserProfile.constraintsJson as Prisma.InputJsonValue,
          },
        },
        projectMemory: {
          create: {
            profileJson: {},
            preferencesJson: {},
            projectDecisionsJson: [],
            knowledgeJson: [],
            version: 1,
          },
        },
      },
      include: {
        workspace: true,
        projectMemory: true,
        userProfile: true,
        activeTaskWorkflowDefinition: {
          include: {
            activeVersion: true,
          },
        },
      },
    });
  }

  async getOrThrow(id: string) {
    const project = await this.prisma.project.findUnique({
      where: { id },
      include: {
        workspace: true,
        projectMemory: true,
        userProfile: true,
        activeTaskWorkflowDefinition: {
          include: {
            activeVersion: true,
          },
        },
      },
    });

    if (!project) {
      throw new NotFoundException(`Project ${id} not found`);
    }

    const withProfile = await this.ensureUserProfileForProject(project);
    return this.injectSystemMcpServers(withProfile);
  }

  async exists(id: string): Promise<void> {
    const project = await this.prisma.project.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!project) {
      throw new NotFoundException(`Project ${id} not found`);
    }
  }

  async getWorkspaceTree(id: string) {
    const project = await this.getOrThrow(id);
    const normalizedRootPath = this.resolveProjectWorkspaceRoot(project);

    try {
      const stat = await fs.stat(normalizedRootPath);
      if (!stat.isDirectory()) {
        throw new Error('Workspace root is not a directory');
      }

      const items = await this.readDirectoryTree(normalizedRootPath, normalizedRootPath, 0, 2);
      return {
        projectId: project.id,
        rootPath: normalizedRootPath,
        exists: true,
        source: 'filesystem',
        items,
      };
    } catch {
      return {
        projectId: project.id,
        rootPath: normalizedRootPath,
        exists: false,
        source: 'virtual',
        items: this.buildVirtualWorkspaceTree(project.slug),
      };
    }
  }

  async getWorkspaceFile(id: string, filePath: string) {
    const project = await this.getOrThrow(id);
    const normalizedRootPath = this.resolveProjectWorkspaceRoot(project);
    const requestedPath = String(filePath || '').trim();

    if (!requestedPath) {
      throw new NotFoundException('File path is required');
    }

    const absolutePath = path.resolve(normalizedRootPath, requestedPath);
    if (!absolutePath.startsWith(normalizedRootPath)) {
      throw new NotFoundException('File path escapes workspace root');
    }

    try {
      const stat = await fs.stat(absolutePath);
      if (!stat.isFile()) {
        throw new NotFoundException(`Workspace file ${requestedPath} is not a file`);
      }

      const contentText = await fs.readFile(absolutePath, 'utf8');
      return {
        projectId: project.id,
        path: requestedPath,
        exists: true,
        source: 'filesystem',
        contentText,
      };
    } catch {
      const virtualFiles = this.buildVirtualWorkspaceFileMap(project.slug);
      if (!(requestedPath in virtualFiles)) {
        throw new NotFoundException(`Workspace file ${requestedPath} not found`);
      }

      return {
        projectId: project.id,
        path: requestedPath,
        exists: false,
        source: 'virtual',
        contentText: virtualFiles[requestedPath],
      };
    }
  }

  async uploadWorkspaceFile(id: string, input: Record<string, unknown>) {
    const project = await this.getOrThrow(id);
    const normalizedRootPath = this.resolveProjectWorkspaceRoot(project);
    const fileName = String(input.fileName || '').trim();
    const directoryPath = String(input.directoryPath || '').trim();
    const contentBase64 = String(input.contentBase64 || '').trim();

    if (!fileName) {
      throw new BadRequestException('fileName is required');
    }
    if (!contentBase64) {
      throw new BadRequestException('contentBase64 is required');
    }
    if (fileName.includes('/') || fileName.includes('\\')) {
      throw new BadRequestException('fileName must not contain path separators');
    }

    const targetDirectory = path.resolve(normalizedRootPath, directoryPath || '.');
    if (
      !targetDirectory.startsWith(normalizedRootPath + path.sep)
      && targetDirectory !== normalizedRootPath
    ) {
      throw new NotFoundException('Directory path escapes workspace root');
    }

    const absolutePath = path.resolve(targetDirectory, fileName);
    if (
      !absolutePath.startsWith(normalizedRootPath + path.sep)
      && absolutePath !== normalizedRootPath
    ) {
      throw new NotFoundException('File path escapes workspace root');
    }

    let fileBuffer: Buffer;
    try {
      fileBuffer = Buffer.from(contentBase64, 'base64');
    } catch {
      throw new BadRequestException('contentBase64 must be valid base64');
    }

    if (!fileBuffer.length) {
      throw new BadRequestException('Uploaded file is empty');
    }

    await fs.mkdir(targetDirectory, { recursive: true });

    let overwritten = false;
    try {
      const stat = await fs.stat(absolutePath);
      overwritten = stat.isFile();
    } catch {
      overwritten = false;
    }

    await fs.writeFile(absolutePath, fileBuffer);

    return {
      projectId: project.id,
      path: path.relative(normalizedRootPath, absolutePath),
      fileName,
      directoryPath,
      bytes: fileBuffer.length,
      uploaded: true,
      overwritten,
    };
  }

  async deleteWorkspaceFile(id: string, filePath: string) {
    const project = await this.getOrThrow(id);
    const normalizedRootPath = this.resolveProjectWorkspaceRoot(project);
    const requestedPath = String(filePath || '').trim();

    if (!requestedPath) {
      throw new NotFoundException('File path is required');
    }

    const absolutePath = path.resolve(normalizedRootPath, requestedPath);
    if (!absolutePath.startsWith(normalizedRootPath + path.sep) && absolutePath !== normalizedRootPath) {
      throw new NotFoundException('File path escapes workspace root');
    }

    try {
      const stat = await fs.stat(absolutePath);
      if (!stat.isFile()) {
        throw new NotFoundException(`Path ${requestedPath} is not a file`);
      }
      await fs.unlink(absolutePath);
      return { projectId: project.id, path: requestedPath, deleted: true };
    } catch (err: unknown) {
      if (err instanceof NotFoundException) throw err;
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') throw new NotFoundException(`File ${requestedPath} not found`);
      throw err;
    }
  }

  async updateProjectMemory(id: string, input: UpdateProjectMemoryDto) {
    const project = await this.getOrThrow(id);

    const data: Prisma.ProjectMemoryUpdateInput = {
      version: {
        increment: 1,
      },
    };

    if (input.profileJson !== undefined) {
      data.profileJson = input.profileJson as Prisma.InputJsonValue;
    }

    if (input.preferencesJson !== undefined) {
      const currentPreferences = (project.projectMemory?.preferencesJson ?? {}) as Record<string, unknown>;
      const nextPreferences = await this.buildResolvedMcpPreferences(
        currentPreferences,
        input.preferencesJson,
      );
      data.preferencesJson = nextPreferences as Prisma.InputJsonValue;
    }

    if (input.projectDecisionsJson !== undefined) {
      data.projectDecisionsJson = input.projectDecisionsJson as Prisma.InputJsonValue;
    }

    if (input.knowledgeJson !== undefined) {
      data.knowledgeJson = input.knowledgeJson as Prisma.InputJsonValue;
    }

    return await this.prisma.projectMemory.update({
      where: { projectId: id },
      data,
    });
  }

  async updateProjectSettings(id: string, input: UpdateProjectSettingsDto) {
    const project = await this.getOrThrow(id);
    const currentPreferences = (project.projectMemory?.preferencesJson ?? {}) as Record<string, unknown>;
    const currentApiSettings = (currentPreferences.apiSettings ?? {}) as Record<string, unknown>;
    const currentMcpServers = normalizeProjectMcpServers(
      currentPreferences.mcpServersManual ?? currentPreferences.mcpServers,
    );
    const currentAdapterIds = this.normalizeStringIdArray(currentPreferences.mcpAdapterIds);

    if (input.userProfileId) {
      const profileExists = await this.prisma.userProfile.findUnique({
        where: { id: input.userProfileId },
        select: { id: true },
      });

      if (!profileExists) {
        throw new NotFoundException(`User profile ${input.userProfileId} not found`);
      }
    }

    const updatedPreferences: Record<string, unknown> = {
      ...currentPreferences,
      apiSettings: {
        ...currentApiSettings,
        ...(input.apiProvider !== undefined ? { provider: input.apiProvider } : {}),
        ...(input.apiKey !== undefined ? { apiKey: input.apiKey } : {}),
        ...(input.apiBaseUrl !== undefined ? { baseUrl: input.apiBaseUrl } : {}),
        ...(input.contextWindow !== undefined ? { contextWindow: input.contextWindow } : {}),
        ...(input.topP !== undefined ? { topP: input.topP } : {}),
        ...(input.topK !== undefined ? { topK: input.topK } : {}),
        ...(input.repeatPenalty !== undefined ? { repeatPenalty: input.repeatPenalty } : {}),
        ...(input.seed !== undefined ? { seed: input.seed } : {}),
        ...(input.systemPromptMode !== undefined ? { systemPromptMode: input.systemPromptMode } : {}),
      },
      ragSearch: {
        ...((currentPreferences.ragSearch ?? {}) as Record<string, unknown>),
        ...(input.ragTopKBefore !== undefined ? { topKBefore: input.ragTopKBefore } : {}),
        ...(input.ragTopKAfter !== undefined ? { topKAfter: input.ragTopKAfter } : {}),
        ...(input.ragSimilarityThreshold !== undefined
          ? { similarityThreshold: input.ragSimilarityThreshold }
          : {}),
        ...(input.ragPostProcessingEnabled !== undefined
          ? { postProcessingEnabled: input.ragPostProcessingEnabled }
          : {}),
        ...(input.ragSimilarityThresholdEnabled !== undefined
          ? { similarityThresholdEnabled: input.ragSimilarityThresholdEnabled }
          : {}),
        ...(input.ragHeuristicEnabled !== undefined
          ? { heuristicEnabled: input.ragHeuristicEnabled }
          : {}),
        ...(input.ragRerankerEnabled !== undefined
          ? { rerankerEnabled: input.ragRerankerEnabled }
          : {}),
        ...(input.ragRerankerTopN !== undefined
          ? { rerankerTopN: input.ragRerankerTopN }
          : {}),
        ...(input.ragRerankerMinScore !== undefined
          ? { rerankerMinScore: input.ragRerankerMinScore }
          : {}),
        ...(input.ragRerankerProvider !== undefined
          ? { rerankerProvider: input.ragRerankerProvider }
          : {}),
        ...(input.ragRerankerModel !== undefined
          ? { rerankerModel: input.ragRerankerModel }
          : {}),
        ...(input.ragRerankerBaseUrl !== undefined
          ? { rerankerBaseUrl: input.ragRerankerBaseUrl }
          : {}),
        ...(input.ragRerankerTimeoutMs !== undefined
          ? { rerankerTimeoutMs: input.ragRerankerTimeoutMs }
          : {}),
        ...(input.ragAlwaysUseForChat !== undefined
          ? { alwaysUseForChat: input.ragAlwaysUseForChat }
          : {}),
      },
      mcpAdapterIds: currentAdapterIds,
      mcpServersManual: currentMcpServers,
    };

    if (input.mcpServersJsonText !== undefined) {
      const rawText = input.mcpServersJsonText.trim();
      try {
        const parsed = rawText ? JSON.parse(rawText) : [];
        updatedPreferences.mcpServersManual = normalizeProjectMcpServers(parsed);
      } catch {
        throw new BadRequestException('MCP servers JSON must be a valid JSON array');
      }
    }

    const resolvedPreferences = await this.buildResolvedMcpPreferences(
      currentPreferences,
      updatedPreferences,
    );

    return await this.prisma.project.update({
      where: { id },
      data: {
        ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
        ...(input.defaultTemperature !== undefined
          ? { defaultTemperature: new Prisma.Decimal(input.defaultTemperature) }
          : {}),
        ...(input.defaultMaxTokens !== undefined ? { defaultMaxTokens: input.defaultMaxTokens } : {}),
        ...(input.defaultSystemPrompt !== undefined ? { defaultSystemPrompt: input.defaultSystemPrompt } : {}),
        ...(input.userProfileId !== undefined
          ? { userProfileId: input.userProfileId || null }
          : {}),
        projectMemory: {
          update: {
            preferencesJson: resolvedPreferences as Prisma.InputJsonValue,
            version: {
              increment: 1,
            },
          },
        },
      },
      include: {
        workspace: true,
        projectMemory: true,
        userProfile: true,
        activeTaskWorkflowDefinition: {
          include: {
            activeVersion: true,
          },
        },
      },
    });
  }

  async upsertMcpServer(
    projectId: string,
    serverName: string | null,
    input: Record<string, unknown>,
  ) {
    const project = await this.getOrThrow(projectId);
    const currentPreferences = (project.projectMemory?.preferencesJson ?? {}) as Record<string, unknown>;
    // Use raw list to preserve extra fields like contextHint across patch cycles
    const rawServers = (
      currentPreferences.mcpServersManual ?? currentPreferences.mcpServers ?? []
    ) as Record<string, unknown>[];

    let updatedRaw: Record<string, unknown>[];
    if (serverName) {
      const found = rawServers.some((s) => String(s.name ?? '') === serverName);
      if (found) {
        updatedRaw = rawServers.map((s) =>
          String(s.name ?? '') === serverName ? { ...s, ...input, name: s.name } : s,
        );
      } else {
        // Server lives in generated/system list — promote it to manual with patch applied.
        // Prefer the generated entry (has correct allowWriteTools from adapter.readOnly).
        // Fall back to merged mcpServers list only if not found in generated.
        const generatedServers = (currentPreferences.mcpServersGenerated ?? []) as Record<string, unknown>[];
        const allServers = (currentPreferences.mcpServers ?? []) as Record<string, unknown>[];
        const generatedEntry =
          generatedServers.find((s) => String(s.name ?? '') === serverName) ??
          allServers.find((s) => String(s.name ?? '') === serverName);
        const base = generatedEntry ? { ...generatedEntry } : { name: serverName };
        updatedRaw = [...rawServers, { ...base, ...input, name: serverName }];
      }
    } else {
      updatedRaw = [...rawServers, { sourceType: 'manual', ...input }];
    }

    const resolved = await this.buildResolvedMcpPreferences(currentPreferences, {
      ...currentPreferences,
      mcpServersManual: updatedRaw,
    });
    await this.prisma.projectMemory.update({
      where: { projectId },
      data: { preferencesJson: resolved as Prisma.InputJsonValue },
    });
    return { ok: true };
  }

  async deleteMcpServer(projectId: string, serverName: string) {
    const project = await this.getOrThrow(projectId);
    const currentPreferences = (project.projectMemory?.preferencesJson ?? {}) as Record<string, unknown>;
    const currentServers = normalizeProjectMcpServers(
      currentPreferences.mcpServersManual ?? currentPreferences.mcpServers,
    );
    const updated = currentServers.filter((s) => s.name !== serverName);
    const resolved = await this.buildResolvedMcpPreferences(currentPreferences, {
      ...currentPreferences,
      mcpServersManual: updated,
    });
    await this.prisma.projectMemory.update({
      where: { projectId },
      data: { preferencesJson: resolved as Prisma.InputJsonValue },
    });
    return { ok: true };
  }

  async toggleMcpServer(projectId: string, serverName: string) {
    const project = await this.getOrThrow(projectId);
    const currentPreferences = (project.projectMemory?.preferencesJson ?? {}) as Record<string, unknown>;
    const currentServers = normalizeProjectMcpServers(
      currentPreferences.mcpServersManual ?? currentPreferences.mcpServers,
    );
    const updated = currentServers.map((s) =>
      s.name === serverName ? { ...s, enabled: !s.enabled } : s,
    );
    const resolved = await this.buildResolvedMcpPreferences(currentPreferences, {
      ...currentPreferences,
      mcpServersManual: updated,
    });
    await this.prisma.projectMemory.update({
      where: { projectId },
      data: { preferencesJson: resolved as Prisma.InputJsonValue },
    });
    return { ok: true };
  }

  private buildDefaultUserProfile(projectName: string) {
    return {
      name: `${projectName} Profile`,
      description: 'Default personalization profile for this project.',
      identityJson: {
        userRole: 'project owner',
        aboutUser: '',
      },
      preferencesJson: {
        language: 'ru',
        tone: '',
        responseFormat: '',
        codingStyle: '',
        interactionRules: '',
      },
      constraintsJson: {
        hardConstraints: '',
        forbiddenActions: '',
      },
    };
  }

  private normalizeStringIdArray(value: unknown): string[] {
    if (!Array.isArray(value)) {
      return [];
    }

    return value
      .filter((item) => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  private sanitizeAdapterServerName(name: string): string {
    return name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'adapter';
  }

  private async buildResolvedMcpPreferences(
    currentPreferences: Record<string, unknown>,
    nextPreferencesInput: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const nextPreferences: Record<string, unknown> = {
      ...currentPreferences,
      ...nextPreferencesInput,
    };

    const manualServers = normalizeProjectMcpServers(
      nextPreferences.mcpServersManual ?? currentPreferences.mcpServersManual ?? currentPreferences.mcpServers,
    );
    const adapterIds = this.normalizeStringIdArray(
      nextPreferences.mcpAdapterIds ?? currentPreferences.mcpAdapterIds,
    );
    const generatedServers = await this.buildGeneratedMcpServers(adapterIds);
    const systemServers = this.buildSystemMcpServers();

    return {
      ...nextPreferences,
      mcpAdapterIds: adapterIds,
      mcpServersManual: manualServers,
      mcpServersGenerated: generatedServers,
      mcpServersSystem: systemServers,
      mcpServers: this.mergeMcpServers(systemServers, manualServers, generatedServers),
    };
  }

  private buildSystemMcpServers(): ProjectMcpServerConfig[] {
    const apiBaseUrl = (
      process.env.MANAGED_MCP_BASE_URL
      || process.env.API_BASE_URL
      || 'http://api:4000/api'
    ).replace(/\/$/, '');

    return [
      {
        name: 'system-scheduled-jobs',
        transport: 'streamable_http',
        enabled: true,
        allowWriteTools: true,
        timeoutMs: 15000,
        sourceType: 'system',
        url: `${apiBaseUrl}/mcp/system/scheduled-jobs`,
      },
      {
        name: 'system-summary',
        transport: 'streamable_http',
        enabled: true,
        allowWriteTools: true,
        timeoutMs: 60000,
        sourceType: 'system',
        url: `${apiBaseUrl}/mcp/system/summary`,
      },
      {
        name: 'system-browser',
        transport: 'streamable_http',
        enabled: true,
        allowWriteTools: false,
        timeoutMs: 45000,
        sourceType: 'system',
        url: `${process.env.BROWSER_MCP_URL || 'http://browser-mcp:4020'}/mcp`,
      },
      {
        name: 'system-rag',
        transport: 'streamable_http',
        enabled: true,
        allowWriteTools: false,
        timeoutMs: 30000,
        sourceType: 'system',
        url: `${apiBaseUrl}/mcp/system/rag`,
      },
    ];
  }

  private injectSystemMcpServers<T extends { projectMemory?: { preferencesJson?: unknown } | null }>(project: T): T {
    if (!project.projectMemory) return project;

    const prefs = (project.projectMemory.preferencesJson ?? {}) as Record<string, unknown>;
    const systemServers = this.buildSystemMcpServers();
    const manualServers = normalizeProjectMcpServers(
      prefs.mcpServersManual ?? prefs.mcpServers,
    );
    const generatedServers = normalizeProjectMcpServers(prefs.mcpServersGenerated);

    return {
      ...project,
      projectMemory: {
        ...project.projectMemory,
        preferencesJson: {
          ...prefs,
          mcpServersSystem: systemServers,
          mcpServers: this.mergeMcpServers(systemServers, manualServers, generatedServers),
        },
      },
    };
  }

  private mergeMcpServers(
    systemServers: ProjectMcpServerConfig[],
    manualServers: ProjectMcpServerConfig[],
    generatedServers: ProjectMcpServerConfig[],
  ): ProjectMcpServerConfig[] {
    const usedNames = new Set<string>();
    const merged: ProjectMcpServerConfig[] = [];

    for (const server of [...systemServers, ...manualServers, ...generatedServers]) {
      const key = server.name.toLowerCase();
      if (usedNames.has(key)) {
        continue;
      }
      usedNames.add(key);
      merged.push(server);
    }

    return merged;
  }

  private async buildGeneratedMcpServers(
    adapterIds: string[],
  ): Promise<ProjectMcpServerConfig[]> {
    if (!adapterIds.length) {
      return [];
    }

    const adapters = await this.prisma.mcpAdapter.findMany({
      where: {
        id: { in: adapterIds },
      },
      orderBy: { name: 'asc' },
    });

    const managedMcpBaseUrl = (
      process.env.MANAGED_MCP_BASE_URL
      || process.env.API_BASE_URL
      || 'http://api:4000/api'
    ).replace(/\/$/, '');

    return adapters.map((adapter) => ({
      name: `adapter-${this.sanitizeAdapterServerName(adapter.name)}`,
      transport: 'streamable_http',
      enabled: adapter.status === 'ready',
      allowWriteTools: !adapter.readOnly,
      timeoutMs: 120000, // long-running ops like pull_image can take minutes
      sourceType: 'adapter',
      sourceAdapterId: adapter.id,
      sourceAdapterName: adapter.name,
      url: `${managedMcpBaseUrl}/mcp-adapters/${adapter.id}/runtime`,
      headers: {
        'X-Agent-Adapter-Id': adapter.id,
      },
    }));
  }

  private async ensureUserProfilesForProjects<
    T extends { id: string; name: string; userProfileId?: string | null; userProfile?: unknown | null }
  >(projects: T[]) {
    const result = [];
    for (const project of projects) {
      result.push(await this.ensureUserProfileForProject(project));
    }
    return result;
  }

  private async ensureUserProfileForProject<
    T extends { id: string; name: string; userProfileId?: string | null; userProfile?: unknown | null }
  >(project: T) {
    if (project.userProfileId || project.userProfile) {
      return project;
    }

    const defaults = this.buildDefaultUserProfile(project.name);
    const updatedProject = await this.prisma.project.update({
      where: { id: project.id },
      data: {
        userProfile: {
          create: {
            name: defaults.name,
            description: defaults.description,
            identityJson: defaults.identityJson as Prisma.InputJsonValue,
            preferencesJson: defaults.preferencesJson as Prisma.InputJsonValue,
            constraintsJson: defaults.constraintsJson as Prisma.InputJsonValue,
          },
        },
      },
      include: {
        workspace: true,
        projectMemory: true,
        userProfile: true,
        activeTaskWorkflowDefinition: {
          include: {
            activeVersion: true,
          },
        },
      },
    });

    return updatedProject;
  }

  private async readDirectoryTree(
    absoluteDir: string,
    rootDir: string,
    depth: number,
    maxDepth: number,
  ): Promise<WorkspaceTreeNode[]> {
    const entries = await fs.readdir(absoluteDir, { withFileTypes: true });
    const sortedEntries = entries
      .filter((entry) => !entry.name.startsWith('.'))
      .sort((a, b) => {
        if (a.isDirectory() && !b.isDirectory()) {
          return -1;
        }
        if (!a.isDirectory() && b.isDirectory()) {
          return 1;
        }
        return a.name.localeCompare(b.name);
      })
      .slice(0, 24);

    const nodes = await Promise.all(
      sortedEntries.map(async (entry) => {
        const fullPath = path.join(absoluteDir, entry.name);
        const relativePath = path.relative(rootDir, fullPath) || '.';

        if (entry.isDirectory()) {
          const node: WorkspaceTreeNode = {
            name: entry.name,
            path: relativePath,
            type: 'directory',
          };

          if (depth < maxDepth) {
            node.children = await this.readDirectoryTree(fullPath, rootDir, depth + 1, maxDepth);
          }

          return node;
        }

        return {
          name: entry.name,
          path: relativePath,
          type: 'file',
        } satisfies WorkspaceTreeNode;
      }),
    );

    return nodes;
  }

  private buildVirtualWorkspaceTree(projectSlug: string): WorkspaceTreeNode[] {
    return [
      {
        name: projectSlug,
        path: '.',
        type: 'directory',
        children: [
          {
            name: 'memory',
            path: 'memory',
            type: 'directory',
            children: [
              { name: 'profile.json', path: 'memory/profile.json', type: 'file' },
              { name: 'preferences.json', path: 'memory/preferences.json', type: 'file' },
              { name: 'decisions.json', path: 'memory/decisions.json', type: 'file' },
            ],
          },
          {
            name: 'tasks',
            path: 'tasks',
            type: 'directory',
            children: [
              { name: 'runs.log', path: 'tasks/runs.log', type: 'file' },
              { name: 'status.json', path: 'tasks/status.json', type: 'file' },
            ],
          },
          {
            name: 'workspace',
            path: 'workspace',
            type: 'directory',
            children: [
              { name: 'src', path: 'workspace/src', type: 'directory', children: [] },
              { name: 'docs', path: 'workspace/docs', type: 'directory', children: [] },
              { name: 'README.md', path: 'workspace/README.md', type: 'file' },
            ],
          },
        ],
      },
    ];
  }

  private buildVirtualWorkspaceFileMap(projectSlug: string): Record<string, string> {
    return {
      'memory/profile.json': JSON.stringify(
        {
          projectBrief: `${projectSlug} memory profile`,
          promptNotes: 'Project-level context, current architecture and constraints.',
          invariants: 'Never violate explicitly defined project invariants.',
        },
        null,
        2,
      ),
      'memory/preferences.json': JSON.stringify(
        {
          workingRules: 'Keep responses concise. Respect existing architecture.',
          responseStyle: 'Practical and implementation-oriented.',
        },
        null,
        2,
      ),
      'memory/decisions.json': JSON.stringify(
        [
          'Worker processes queued runs through Redis.',
          'Web UI is served from a containerized environment.',
        ],
        null,
        2,
      ),
      'tasks/runs.log': [
        'run queued',
        'worker picked job',
        'assistant message written',
        'run completed',
      ].join('\n'),
      'tasks/status.json': JSON.stringify(
        {
          current: 'idle',
          queue: 'ready',
        },
        null,
        2,
      ),
      'workspace/README.md': [
        `# ${projectSlug}`,
        '',
        'Virtual workspace preview.',
        'Real file contents will appear after workspace provisioning.',
      ].join('\n'),
    };
  }
}
