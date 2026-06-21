import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { promises as fs } from 'fs';
import * as path from 'path';
import { CreateProjectDto } from '../common/dto/create-project.dto';
import { UpdateProjectMemoryDto } from '../common/dto/update-project-memory.dto';
import { UpdateProjectSettingsDto } from '../common/dto/update-project-settings.dto';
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

  list() {
    return this.prisma.project.findMany({
      include: {
        workspace: true,
        projectMemory: true,
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  create(input: CreateProjectDto) {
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
      },
    });
  }

  async getOrThrow(id: string) {
    const project = await this.prisma.project.findUnique({
      where: { id },
      include: {
        workspace: true,
        projectMemory: true,
      },
    });

    if (!project) {
      throw new NotFoundException(`Project ${id} not found`);
    }

    return project;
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
    const workspaceRoot = process.env.WORKSPACE_ROOT || '/workspaces';
    const resolvedRootPath = project.workspace?.rootPath || path.join(workspaceRoot, project.slug);
    const normalizedRootPath = path.resolve(resolvedRootPath);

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
    const workspaceRoot = process.env.WORKSPACE_ROOT || '/workspaces';
    const resolvedRootPath = project.workspace?.rootPath || path.join(workspaceRoot, project.slug);
    const normalizedRootPath = path.resolve(resolvedRootPath);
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

  async updateProjectMemory(id: string, input: UpdateProjectMemoryDto) {
    await this.exists(id);

    const data: Prisma.ProjectMemoryUpdateInput = {
      version: {
        increment: 1,
      },
    };

    if (input.profileJson !== undefined) {
      data.profileJson = input.profileJson as Prisma.InputJsonValue;
    }

    if (input.preferencesJson !== undefined) {
      data.preferencesJson = input.preferencesJson as Prisma.InputJsonValue;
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

    const updatedPreferences: Record<string, unknown> = {
      ...currentPreferences,
      apiSettings: {
        ...currentApiSettings,
        ...(input.apiProvider !== undefined ? { provider: input.apiProvider } : {}),
        ...(input.apiKey !== undefined ? { apiKey: input.apiKey } : {}),
      },
    };

    return await this.prisma.project.update({
      where: { id },
      data: {
        ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
        projectMemory: {
          update: {
            preferencesJson: updatedPreferences as Prisma.InputJsonValue,
            version: {
              increment: 1,
            },
          },
        },
      },
      include: {
        workspace: true,
        projectMemory: true,
      },
    });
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
