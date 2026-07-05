import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { promises as fs } from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { CreateKnowledgeSourceDto } from '../common/dto/create-knowledge-source.dto';
import { RagSearchDto } from '../common/dto/rag-search.dto';
import {
  IngestChunkDto,
  IngestIndexedFileDto,
} from '../common/dto/ingest-indexed-file.dto';
import { MarkDeletedFilesDto } from '../common/dto/mark-deleted-files.dto';
import {
  EMBEDDING_PROVIDER,
  EmbeddingProvider,
} from './embedding/embedding-provider.interface';
import { ChunkerService } from './chunking/chunker.service';
import {
  ExternalRagFileBatchDto,
  ExternalRagFileDto,
  ExternalRagProjectSearchDto,
} from '../common/dto/external-rag-file.dto';
import { UpsertExternalRagProjectDto } from '../common/dto/external-rag-project.dto';
import { UpdateRagProjectMetadataDto } from '../common/dto/update-rag-project-metadata.dto';
import { RerankerConfig, RerankerService } from './reranker.service';

export interface SearchRow {
  id: string;
  content: string;
  symbolName: string | null;
  startLine: number;
  endLine: number;
  path: string;
  language: string;
  distance: number;
  heuristicScore?: number;
  rerankerScore?: number;
  rerankerReason?: string;
}

type RagSearchMeta = {
  postProcessingEnabled: boolean;
  similarityThresholdEnabled: boolean;
  heuristicEnabled: boolean;
  rerankerEnabled: boolean;
  rerankerApplied: boolean;
  rerankerProvider: string;
  rerankerModel: string;
  rerankerFallbackReason?: string;
  topKBefore: number;
  topKAfter: number;
  similarityThreshold: number;
  rerankerTopN: number;
  rerankerMinScore: number;
  fetchedCount: number;
  thresholdPassedCount: number;
  thresholdFilteredCount: number;
  heuristicFilteredCount: number;
  rerankerInputCount: number;
  rerankerFilteredCount: number;
  dedupedCount: number;
  finalCount: number;
};

type RagSearchDefaults = {
  postProcessingEnabled: boolean;
  similarityThresholdEnabled: boolean;
  heuristicEnabled: boolean;
  rerankerEnabled: boolean;
  topKBefore: number;
  topKAfter: number;
  similarityThreshold: number;
  rerankerTopN: number;
  rerankerMinScore: number;
  rerankerConfig: RerankerConfig;
};

type RankedSearchRow = SearchRow & {
  heuristicScore: number;
  heuristicSignals: {
    queryTermMatches: number;
    fileNameMatches: number;
    pathMention: boolean;
    exactQueryMatch: boolean;
  };
};

const RAG_IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', '.turbo', 'coverage', 'vendor',
]);
const RAG_MAX_FILE_BYTES = 512 * 1024;
const RAG_ALLOWED_EXT = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.json', '.yml', '.yaml', '.md', '.mdx',
  '.css', '.html', '.sql', '.py', '.go', '.php', '.prisma', '.txt', '.pdf',
]);

type SourceDiagnosticItem = {
  path: string;
  extension: string;
  sizeBytes: number;
  reason: string;
};

@Injectable()
export class RagService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly chunker: ChunkerService,
    private readonly reranker: RerankerService,
    @Inject(EMBEDDING_PROVIDER)
    private readonly embeddingProvider: EmbeddingProvider,
  ) {}

  async createSource(dto: CreateKnowledgeSourceDto) {
    return this.prisma.knowledgeSource.create({
      data: {
        projectId: dto.projectId,
        rootPath: dto.rootPath,
        kind: dto.kind || 'workspace',
      },
    });
  }

  async getSourceOrThrow(id: string) {
    const source = await this.prisma.knowledgeSource.findUnique({
      where: { id },
    });
    if (!source) {
      throw new NotFoundException(`KnowledgeSource ${id} not found`);
    }
    return source;
  }

  async getSourceDetail(id: string) {
    const source = await this.getSourceOrThrow(id);
    const indexedFiles = await this.prisma.indexedFile.findMany({
      where: { sourceId: id, status: 'indexed' },
      select: { path: true, contentHash: true, updatedAt: true },
      orderBy: { path: 'asc' },
    });

    const diagnostics = await this.inspectSourceFiles(source, indexedFiles);

    return {
      ...source,
      indexedFileCount: indexedFiles.length,
      diagnostics,
    };
  }

  /** Lightweight {path, contentHash} listing the worker diffs against before re-embedding. */
  async listFiles(sourceId: string) {
    return this.prisma.indexedFile.findMany({
      where: { sourceId, status: 'indexed' },
      select: { path: true, contentHash: true },
    });
  }

  async listSources(projectId?: string) {
    return this.prisma.knowledgeSource.findMany({
      where: projectId ? { projectId } : undefined,
      orderBy: { createdAt: 'desc' },
    });
  }

  async listRagProjects() {
    const projectIds = (
      await this.prisma.project.findMany({
        select: { id: true },
        orderBy: { updatedAt: 'desc' },
      })
    ).map((item) => item.id);

    if (projectIds.length === 0) {
      return [];
    }

    const items = await Promise.all(
      projectIds.map((projectId) => this.getRagProjectStats(projectId)),
    );
    return items.sort((a, b) => {
      const aTime = a.lastIndexedAt ? new Date(a.lastIndexedAt).getTime() : 0;
      const bTime = b.lastIndexedAt ? new Date(b.lastIndexedAt).getTime() : 0;
      return bTime - aTime || a.name.localeCompare(b.name);
    });
  }

  async getRagProjectStats(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { workspace: true, projectMemory: true },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }

    const sources = await this.prisma.knowledgeSource.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
    });

    const sourceStats = await Promise.all(
      sources.map(async (source) => {
        const [indexedFileCount, deletedFileCount, chunkCount] = await Promise.all([
          this.prisma.indexedFile.count({
            where: { sourceId: source.id, status: 'indexed' },
          }),
          this.prisma.indexedFile.count({
            where: { sourceId: source.id, status: 'deleted' },
          }),
          this.prisma.chunk.count({
            where: { file: { sourceId: source.id } },
          }),
        ]);

        return {
          id: source.id,
          kind: source.kind,
          rootPath: source.rootPath,
          status: source.status,
          lastIndexedAt: source.lastIndexedAt,
          lastErrorText: source.lastErrorText,
          indexedFileCount,
          deletedFileCount,
          chunkCount,
          updatedAt: source.updatedAt,
        };
      }),
    );

    const [indexedFileCount, deletedFileCount, chunkCount, embeddingCount] =
      await Promise.all([
        this.prisma.indexedFile.count({
          where: { projectId, status: 'indexed' },
        }),
        this.prisma.indexedFile.count({
          where: { projectId, status: 'deleted' },
        }),
        this.prisma.chunk.count({ where: { projectId } }),
        this.prisma.embedding.count({ where: { projectId } }),
      ]);

    const statusCounts = sourceStats.reduce(
      (acc, source) => {
        if (source.status in acc) {
          acc[source.status as keyof typeof acc] += 1;
        }
        return acc;
      },
      { pending: 0, indexing: 0, ready: 0, failed: 0 },
    );

    const lastIndexedAt = sourceStats
      .map((source) => source.lastIndexedAt)
      .filter(Boolean)
      .sort((a, b) => new Date(String(b)).getTime() - new Date(String(a)).getTime())[0] ?? null;

    const profile = (project.projectMemory?.profileJson ?? {}) as Record<string, unknown>;
    const externalRagProject = this.asRecord(profile.externalRagProject);
    const resolvedProvider = String(externalRagProject.provider || 'internal-ui');
    const resolvedExternalProjectId = String(
      externalRagProject.externalProjectId || project.slug,
    );
    const usesFallbackExternalProjectId = !externalRagProject.externalProjectId;

    return {
      projectId: project.id,
      name: project.name,
      slug: project.slug,
      description: project.description,
      workspace: project.workspace
        ? {
            rootPath: project.workspace.rootPath,
            runtimeProfile: project.workspace.runtimeProfile,
            status: project.workspace.status,
          }
        : null,
      sourceCount: sourceStats.length,
      sourceStatuses: statusCounts,
      indexedFileCount,
      deletedFileCount,
      chunkCount,
      embeddingCount,
      lastIndexedAt,
      externalAuth: {
        provider: resolvedProvider,
        externalProjectId: resolvedExternalProjectId,
        hasProjectApiKey: Boolean(externalRagProject.projectApiKeyHash),
        usesFallbackExternalProjectId,
      },
      sources: sourceStats,
    };
  }

  async upsertExternalProject(dto: UpsertExternalRagProjectDto) {
    const provider = this.normalizeProvider(dto.provider);
    const slug = dto.slug?.trim() || this.buildExternalProjectSlug(provider, dto.externalProjectId);
    const rootPath = dto.rootPath?.trim() || '/';
    const projectApiKey = dto.projectApiKey?.trim();
    let projectCreated = false;

    let project = await this.prisma.project.findUnique({
      where: { slug },
      include: { workspace: true },
    });

    if (!project) {
      if (!projectApiKey) {
        throw new BadRequestException(
          'projectApiKey is required when creating an external RAG project',
        );
      }

      const userProfile = await this.prisma.userProfile.create({
        data: {
          name: `${dto.name} IDE profile`,
          description: 'Auto-created profile for external IDE RAG integration',
          identityJson: {
            source: 'external-rag',
            provider,
            externalProjectId: dto.externalProjectId,
          },
          preferencesJson: {},
          constraintsJson: {},
        },
      });

      project = await this.prisma.project.create({
        data: {
          name: dto.name,
          slug,
          description:
            dto.description
            || `External IDE project (${provider}:${dto.externalProjectId})`,
          defaultModel: 'gpt-4.1-mini',
          defaultTemperature: 1,
          defaultMaxTokens: 4000,
          defaultSystemPrompt: '',
          defaultContextStrategy: 'full_history',
          defaultRecentMessagesLimit: 12,
          enableContextCompression: false,
          uncompressedMessagesCount: 4,
          policyMode: 'workspace_edit_with_confirmation',
          userProfileId: userProfile.id,
          workspace: {
            create: {
              storageDriver: 'external',
              runtimeProfile: 'rag-external',
              rootPath,
              status: 'ready',
            },
          },
          projectMemory: {
            create: {
              profileJson: {
                externalRagProject: {
                  provider,
                  externalProjectId: dto.externalProjectId,
                  projectApiKeyHash: projectApiKey ? this.sha256(projectApiKey) : null,
                },
              },
              preferencesJson: {},
              projectDecisionsJson: [],
              knowledgeJson: [],
              version: 1,
            },
          },
        },
        include: { workspace: true },
      });
      projectCreated = true;
    } else {
      const currentMemory = await this.prisma.projectMemory.findUnique({
        where: { projectId: project.id },
      });
      const currentProfile = (currentMemory?.profileJson ?? {}) as Record<string, unknown>;
      const currentExternal = this.asRecord(currentProfile.externalRagProject);

      project = await this.prisma.project.update({
        where: { id: project.id },
        data: {
          name: dto.name,
          description: dto.description ?? project.description,
          workspace: {
            upsert: {
              create: {
                storageDriver: 'external',
                runtimeProfile: 'rag-external',
                rootPath,
                status: 'ready',
              },
              update: {
                rootPath,
                runtimeProfile: 'rag-external',
                storageDriver: 'external',
              },
            },
          },
          projectMemory: {
            upsert: {
              create: {
                profileJson: {
                  externalRagProject: {
                    provider,
                    externalProjectId: dto.externalProjectId,
                    projectApiKeyHash: projectApiKey ? this.sha256(projectApiKey) : null,
                  },
                },
                preferencesJson: {},
                projectDecisionsJson: [],
                knowledgeJson: [],
                version: 1,
              },
              update: {
                profileJson: {
                  ...currentProfile,
                  externalRagProject: {
                    ...currentExternal,
                    provider,
                    externalProjectId: dto.externalProjectId,
                    projectApiKeyHash: projectApiKey
                      ? this.sha256(projectApiKey)
                      : currentExternal.projectApiKeyHash ?? null,
                  },
                },
              },
            },
          },
        },
        include: { workspace: true },
      });
    }

    let source = await this.prisma.knowledgeSource.findFirst({
      where: {
        projectId: project.id,
        kind: 'ide',
        rootPath,
      },
    });

    let sourceCreated = false;
    if (!source) {
      source = await this.prisma.knowledgeSource.create({
        data: {
          projectId: project.id,
          rootPath,
          kind: 'ide',
          status: 'ready',
        },
      });
      sourceCreated = true;
    }

    return {
      projectId: project.id,
      projectSlug: project.slug,
      sourceId: source.id,
      created: projectCreated,
      sourceCreated,
      projectApiKeyUpdated: Boolean(projectApiKey),
    };
  }

  async ingestExternalFile(projectId: string, dto: ExternalRagFileDto) {
    const source = await this.getDefaultExternalSource(projectId);
    return this.ingestExternalFileForSource(source.id, source.projectId, dto);
  }

  private async ingestExternalFileForSource(
    sourceId: string,
    projectId: string,
    dto: ExternalRagFileDto,
  ) {
    const normalized = this.normalizeExternalFile(dto);
    const contentHash = this.sha256(normalized.content);
    const existing = await this.prisma.indexedFile.findUnique({
      where: { sourceId_path: { sourceId, path: normalized.path } },
      select: { id: true, contentHash: true },
    });

    if (existing && existing.contentHash === contentHash) {
      return { skipped: true, fileId: existing.id };
    }

    const rawChunks = this.chunker.chunkFile(normalized.path, normalized.content);
    const embeddings = rawChunks.length > 0
      ? await this.embeddingProvider.embed(rawChunks.map((chunk) => chunk.content))
      : [];

    return this.ingestFile(sourceId, {
      path: normalized.path,
      language: normalized.language,
      contentHash,
      embeddingModel: this.embeddingProvider.name,
      chunks: rawChunks.map((chunk, index) => ({
        ...chunk,
        contentHash: this.sha256(chunk.content),
        embedding: embeddings[index],
      })),
    });
  }

  async ingestExternalFilesBatch(projectId: string, dto: ExternalRagFileBatchDto) {
    const source = await this.getDefaultExternalSource(projectId);
    const items = [];
    for (const file of dto.files) {
      const result = await this.ingestExternalFileForSource(
        source.id,
        source.projectId,
        file,
      );
      items.push({
        path: file.path,
        ...result,
      });
    }
    return {
      projectId,
      total: items.length,
      skipped: items.filter((item) => item.skipped).length,
      indexed: items.filter((item) => !item.skipped).length,
      items,
    };
  }

  async deleteExternalFiles(projectId: string, dto: MarkDeletedFilesDto) {
    const source = await this.getDefaultExternalSource(projectId);
    return this.markDeletedFiles(source.id, dto);
  }

  async searchExternalProject(projectId: string, dto: ExternalRagProjectSearchDto) {
    return this.search({
      projectId,
      query: dto.query,
      limit: dto.limit,
      topKBefore: dto.topKBefore,
      topKAfter: dto.topKAfter,
      similarityThreshold: dto.similarityThreshold,
      similarityThresholdEnabled: dto.similarityThresholdEnabled,
      heuristicEnabled: dto.heuristicEnabled,
      rerankerEnabled: dto.rerankerEnabled,
      rerankerTopN: dto.rerankerTopN,
      rerankerMinScore: dto.rerankerMinScore,
    });
  }

  async updateRagProjectMetadata(projectId: string, dto: UpdateRagProjectMetadataDto) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { workspace: true, projectMemory: true },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }

    const nextSlug = dto.slug?.trim();
    if (nextSlug && nextSlug !== project.slug) {
      const slugOwner = await this.prisma.project.findUnique({
        where: { slug: nextSlug },
        select: { id: true },
      });
      if (slugOwner && slugOwner.id !== projectId) {
        throw new BadRequestException(`Project slug "${nextSlug}" is already in use`);
      }
    }

    const currentProfile = (project.projectMemory?.profileJson ?? {}) as Record<string, unknown>;
    const currentExternal = this.asRecord(currentProfile.externalRagProject);
    const provider = dto.provider?.trim() || String(currentExternal.provider || 'internal-ui');
    const externalProjectId = dto.externalProjectId?.trim()
      || String(currentExternal.externalProjectId || nextSlug || project.slug);
    const rootPath = dto.rootPath?.trim();

    const updated = await this.prisma.project.update({
      where: { id: projectId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.slug !== undefined ? { slug: nextSlug } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(rootPath !== undefined
          ? {
              workspace: {
                upsert: {
                  create: {
                    storageDriver: 'external',
                    runtimeProfile: 'rag-external',
                    rootPath,
                    status: 'ready',
                  },
                  update: { rootPath },
                },
              },
            }
          : {}),
        projectMemory: {
          upsert: {
            create: {
              profileJson: {
                externalRagProject: {
                  provider,
                  externalProjectId,
                  projectApiKeyHash: currentExternal.projectApiKeyHash ?? null,
                },
              },
              preferencesJson: {},
              projectDecisionsJson: [],
              knowledgeJson: [],
              version: 1,
            },
            update: {
              profileJson: {
                ...currentProfile,
                externalRagProject: {
                  ...currentExternal,
                  provider,
                  externalProjectId,
                },
              } as Prisma.InputJsonValue,
              version: {
                increment: 1,
              },
            },
          },
        },
      },
      include: { workspace: true, projectMemory: true },
    });

    if (rootPath !== undefined) {
      await this.prisma.knowledgeSource.updateMany({
        where: { projectId, kind: 'ide' },
        data: { rootPath },
      });
    }

    return this.getRagProjectStats(updated.id);
  }

  async setExternalProjectApiKey(projectId: string, projectApiKey: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { projectMemory: true },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }

    const currentProfile = (project.projectMemory?.profileJson ?? {}) as Record<string, unknown>;
    const currentExternal = this.asRecord(currentProfile.externalRagProject);
    const keyHash = this.sha256(projectApiKey.trim());
    const externalProjectId = String(currentExternal.externalProjectId || project.slug);
    const provider = String(currentExternal.provider || 'internal-ui');

    await this.prisma.projectMemory.upsert({
      where: { projectId },
      create: {
        projectId,
        profileJson: {
          externalRagProject: {
            ...currentExternal,
            provider,
            externalProjectId,
            projectApiKeyHash: keyHash,
          },
        },
        preferencesJson: {},
        projectDecisionsJson: [],
        knowledgeJson: [],
        version: 1,
      },
      update: {
        profileJson: {
          ...currentProfile,
          externalRagProject: {
            ...currentExternal,
            provider,
            externalProjectId,
            projectApiKeyHash: keyHash,
          },
        },
      },
    });

    return {
      projectId,
      updated: true,
      hasProjectApiKey: true,
    };
  }

  async regenerateExternalProjectApiKey(projectId: string) {
    const projectApiKey = this.generateProjectApiKey();
    await this.setExternalProjectApiKey(projectId, projectApiKey);
    return {
      projectId,
      projectApiKey,
      generated: true,
    };
  }

  async clearExternalProjectApiKey(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { projectMemory: true },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }

    const currentProfile = (project.projectMemory?.profileJson ?? {}) as Record<string, unknown>;
    const currentExternal = this.asRecord(currentProfile.externalRagProject);
    const externalProjectId = String(currentExternal.externalProjectId || project.slug);
    const provider = String(currentExternal.provider || 'internal-ui');

    await this.prisma.projectMemory.upsert({
      where: { projectId },
      create: {
        projectId,
        profileJson: {
          externalRagProject: {
            ...currentExternal,
            provider,
            externalProjectId,
            projectApiKeyHash: null,
          },
        },
        preferencesJson: {},
        projectDecisionsJson: [],
        knowledgeJson: [],
        version: 1,
      },
      update: {
        profileJson: {
          ...currentProfile,
          externalRagProject: {
            ...currentExternal,
            provider,
            externalProjectId,
            projectApiKeyHash: null,
          },
        },
      },
    });

    return {
      projectId,
      cleared: true,
      hasProjectApiKey: false,
    };
  }

  async deleteSource(id: string) {
    await this.getSourceOrThrow(id);
    await this.prisma.knowledgeSource.delete({ where: { id } });
    return { deleted: true };
  }

  async enqueueIndex(id: string) {
    const source = await this.getSourceOrThrow(id);
    await this.prisma.knowledgeSource.update({
      where: { id },
      data: { status: 'indexing', lastErrorText: null },
    });
    await this.queue.enqueueRagIndexJob(source.id);
    return { queued: true, sourceId: source.id };
  }

  /** Called by the worker after it finishes (or fails) a full index pass. */
  async completeIndex(id: string, errorText?: string) {
    return this.prisma.knowledgeSource.update({
      where: { id },
      data: {
        status: errorText ? 'failed' : 'ready',
        lastErrorText: errorText ?? null,
        lastIndexedAt: errorText ? undefined : new Date(),
      },
    });
  }

  private async inspectSourceFiles(
    source: { id: string; rootPath: string },
    indexedFiles: Array<{ path: string; contentHash: string; updatedAt: Date }>,
  ) {
    const workspaceRoot = process.env.WORKSPACE_ROOT || '/workspaces';
    const fullRoot = path.join(workspaceRoot, source.rootPath);
    const indexedByPath = new Map(indexedFiles.map((file) => [file.path, file]));
    const indexed: SourceDiagnosticItem[] = [];
    const skipped: SourceDiagnosticItem[] = [];
    const pending: SourceDiagnosticItem[] = [];

    const walk = async (dir: string, relativeTo: string): Promise<string[]> => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const out: string[] = [];
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (RAG_IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
          out.push(...await walk(path.join(dir, entry.name), relativeTo));
          continue;
        }
        out.push(path.relative(relativeTo, path.join(dir, entry.name)));
      }
      return out;
    };

    let relativePaths: string[] = [];
    try {
      relativePaths = await walk(fullRoot, fullRoot);
    } catch (error) {
      return {
        rootResolvedPath: fullRoot,
        exists: false,
        errorText: error instanceof Error ? error.message : 'Source path is not readable',
        discoveredCount: 0,
        indexedCount: indexedFiles.length,
        skippedCount: 0,
        pendingCount: 0,
        byReason: {},
        indexed,
        skipped,
        pending,
      };
    }

    const byReason: Record<string, number> = {};
    for (const relPath of relativePaths.sort()) {
      const fullPath = path.join(fullRoot, relPath);
      const ext = path.extname(relPath).toLowerCase();
      let stat;
      try {
        stat = await fs.stat(fullPath);
      } catch {
        continue;
      }

      const item = {
        path: relPath,
        extension: ext || '',
        sizeBytes: stat.size,
      };

      if (!RAG_ALLOWED_EXT.has(ext)) {
        skipped.push({ ...item, reason: 'unsupported_extension' });
        byReason.unsupported_extension = (byReason.unsupported_extension ?? 0) + 1;
        continue;
      }
      if (stat.size > RAG_MAX_FILE_BYTES) {
        skipped.push({ ...item, reason: 'too_large' });
        byReason.too_large = (byReason.too_large ?? 0) + 1;
        continue;
      }
      if (stat.size === 0) {
        skipped.push({ ...item, reason: 'empty_file' });
        byReason.empty_file = (byReason.empty_file ?? 0) + 1;
        continue;
      }
      if (indexedByPath.has(relPath)) {
        indexed.push({ ...item, reason: 'indexed' });
        continue;
      }
      pending.push({ ...item, reason: 'eligible_not_indexed' });
      byReason.eligible_not_indexed = (byReason.eligible_not_indexed ?? 0) + 1;
    }

    return {
      rootResolvedPath: fullRoot,
      exists: true,
      errorText: null,
      discoveredCount: relativePaths.length,
      indexedCount: indexed.length,
      skippedCount: skipped.length,
      pendingCount: pending.length,
      byReason,
      indexed,
      skipped,
      pending,
    };
  }

  /**
   * Upserts one file's chunks + embeddings. Skips entirely if the file's
   * contentHash is unchanged from the last index pass — this is what makes
   * re-indexing incremental instead of a full rebuild.
   */
  async ingestFile(sourceId: string, dto: IngestIndexedFileDto) {
    const source = await this.getSourceOrThrow(sourceId);

    const existing = await this.prisma.indexedFile.findUnique({
      where: { sourceId_path: { sourceId, path: dto.path } },
    });
    if (existing && existing.contentHash === dto.contentHash) {
      return { skipped: true, fileId: existing.id };
    }

    const file = await this.prisma.indexedFile.upsert({
      where: { sourceId_path: { sourceId, path: dto.path } },
      create: {
        sourceId,
        projectId: source.projectId,
        path: dto.path,
        language: dto.language,
        contentHash: dto.contentHash,
        status: 'indexed',
      },
      update: {
        language: dto.language,
        contentHash: dto.contentHash,
        status: 'indexed',
      },
    });

    // Replace chunks wholesale for this file — simplest correct behavior for
    // an MVP; per-chunk hash diffing can be added once full-file replace
    // shows up as a real cost (it currently runs file-skip first, above).
    await this.prisma.chunk.deleteMany({ where: { fileId: file.id } });

    for (const chunk of dto.chunks) {
      await this.insertChunkWithEmbedding(
        file.id,
        source.projectId,
        chunk,
        dto.embeddingModel,
      );
    }

    return { skipped: false, fileId: file.id, chunkCount: dto.chunks.length };
  }

  async markDeletedFiles(sourceId: string, dto: MarkDeletedFilesDto) {
    await this.prisma.indexedFile.updateMany({
      where: { sourceId, path: { in: dto.paths } },
      data: { status: 'deleted' },
    });
    const fileIds = await this.prisma.indexedFile.findMany({
      where: { sourceId, path: { in: dto.paths } },
      select: { id: true },
    });
    await this.prisma.chunk.deleteMany({
      where: { fileId: { in: fileIds.map((f) => f.id) } },
    });
    return { deletedCount: fileIds.length };
  }

  async search(dto: RagSearchDto) {
    const defaults = await this.getRagSearchDefaults(dto.projectId);
    const similarityThresholdEnabled =
      dto.similarityThresholdEnabled ?? defaults.similarityThresholdEnabled;
    const heuristicEnabled = dto.heuristicEnabled ?? defaults.heuristicEnabled;
    const rerankerEnabled = dto.rerankerEnabled ?? defaults.rerankerEnabled;
    const postProcessingEnabled =
      similarityThresholdEnabled || heuristicEnabled || rerankerEnabled;
    const topKAfter = dto.topKAfter ?? dto.limit ?? defaults.topKAfter;
    const topKBefore = postProcessingEnabled
      ? Math.max(topKAfter, Math.min(dto.topKBefore ?? defaults.topKBefore, 100))
      : topKAfter;
    const similarityThreshold = dto.similarityThreshold ?? defaults.similarityThreshold;
    const rerankerTopN = dto.rerankerTopN ?? defaults.rerankerTopN;
    const rerankerMinScore = dto.rerankerMinScore ?? defaults.rerankerMinScore;
    const rerankerConfig: RerankerConfig = {
      ...defaults.rerankerConfig,
      enabled: rerankerEnabled,
      topN: rerankerTopN,
      minScore: rerankerMinScore,
    };
    const [queryVector] = await this.embeddingProvider.embed([dto.query]);
    const vectorLiteral = this.toVectorLiteral(queryVector);

    const rows = await this.prisma.$queryRawUnsafe<SearchRow[]>(
      `
      SELECT
        c.id,
        c.content,
        c."symbolName",
        c."startLine",
        c."endLine",
        f.path,
        f.language,
        (e.vector <=> $1::vector) AS distance
      FROM rag_embeddings e
      JOIN rag_chunks c ON c.id = e."chunkId"
      JOIN rag_indexed_files f ON f.id = c."fileId"
      WHERE c."projectId" = $2 AND f.status = 'indexed'
      ORDER BY e.vector <=> $1::vector
      LIMIT $3
      `,
      vectorLiteral,
      dto.projectId,
      topKBefore,
    );

    const thresholdPassed = similarityThresholdEnabled
      ? rows.filter((row) => Number(row.distance) <= similarityThreshold)
      : rows;
    const thresholdFilteredCount = similarityThresholdEnabled ? rows.length - thresholdPassed.length : 0;
    const reranked: RankedSearchRow[] = heuristicEnabled
      ? this.rankByHeuristics(dto.query, thresholdPassed, similarityThreshold)
      : [];
    const heuristicallyFiltered = heuristicEnabled
      ? reranked.filter((row) => this.passesHeuristicFilter(row, similarityThreshold))
      : thresholdPassed;
    const heuristicFilteredCount = heuristicEnabled ? reranked.length - heuristicallyFiltered.length : 0;
    const rerankerInput = rerankerEnabled
      ? heuristicallyFiltered.slice(0, Math.max(topKAfter, Math.min(rerankerTopN, heuristicallyFiltered.length)))
      : heuristicallyFiltered;
    const rerankerResult = rerankerEnabled
      ? await this.reranker.rerank(dto.query, rerankerInput, rerankerConfig)
      : {
          applied: false,
          provider: rerankerConfig.provider,
          model: rerankerConfig.model,
          fallbackReason: 'Reranker disabled.',
          items: rerankerInput,
        };
    const rerankerFiltered = rerankerEnabled
      ? rerankerResult.items.filter((row) =>
          typeof row.rerankerScore === 'number' ? row.rerankerScore >= rerankerMinScore : true,
        )
      : rerankerResult.items;
    const rerankerFilteredCount = rerankerInput.length - rerankerFiltered.length;
    const deduped = this.dedupeOverlapping(rerankerFiltered);
    const items = deduped.slice(0, topKAfter);

    const result = {
      items,
      meta: {
        postProcessingEnabled,
        similarityThresholdEnabled,
        heuristicEnabled,
        rerankerEnabled,
        rerankerApplied: rerankerResult.applied,
        rerankerProvider: rerankerResult.provider,
        rerankerModel: rerankerResult.model,
        rerankerFallbackReason: rerankerResult.fallbackReason,
        topKBefore,
        topKAfter,
        similarityThreshold,
        rerankerTopN,
        rerankerMinScore,
        fetchedCount: rows.length,
        thresholdPassedCount: thresholdPassed.length,
        thresholdFilteredCount,
        heuristicFilteredCount,
        rerankerInputCount: rerankerInput.length,
        rerankerFilteredCount,
        dedupedCount: deduped.length,
        finalCount: items.length,
      } satisfies RagSearchMeta,
    };

    await this.logRagSearch(dto, result);
    return result;
  }

  /**
   * Drops lower-ranked results whose line range overlaps a better-ranked
   * chunk from the same file — cheap stand-in for a reranking model until
   * there's evidence a real one is needed.
   */
  private dedupeOverlapping<T extends SearchRow>(rows: T[]): T[] {
    const kept: SearchRow[] = [];
    const rangesByPath = new Map<string, Array<[number, number]>>();

    for (const row of rows) {
      const ranges = rangesByPath.get(row.path) || [];
      const overlaps = ranges.some(
        ([start, end]) => row.startLine <= end && row.endLine >= start,
      );
      if (overlaps) {
        continue;
      }
      ranges.push([row.startLine, row.endLine]);
      rangesByPath.set(row.path, ranges);
      kept.push(row);
    }

    return kept as T[];
  }

  private rankByHeuristics(
    query: string,
    rows: SearchRow[],
    similarityThreshold: number,
  ): RankedSearchRow[] {
    const terms = this.tokenizeSearchQuery(query);
    const normalizedQuery = query.trim().toLowerCase();
    const thresholdBase = similarityThreshold > 0 ? similarityThreshold : 1;

    return rows
      .map((row) => {
        const lowerPath = row.path.toLowerCase();
        const lowerContent = row.content.toLowerCase();
        const queryTermMatches = terms.reduce((count, term) =>
          count + (lowerContent.includes(term) ? 1 : 0), 0,
        );
        const fileNameMatches = terms.reduce((count, term) =>
          count + (lowerPath.includes(term) ? 1 : 0), 0,
        );
        const pathMention = normalizedQuery.length >= 3 && lowerPath.includes(normalizedQuery);
        const exactQueryMatch =
          normalizedQuery.length >= 4 && normalizedQuery.length <= 160
            ? lowerContent.includes(normalizedQuery)
            : false;
        const distanceWeight = Math.max(0, 1 - (Number(row.distance) / thresholdBase));

        const heuristicScore =
          distanceWeight * 100
          + queryTermMatches * 6
          + fileNameMatches * 10
          + (pathMention ? 18 : 0)
          + (exactQueryMatch ? 16 : 0)
          + (row.symbolName ? 2 : 0)
          - (row.content.trim().length < 80 ? 4 : 0);

        return {
          ...row,
          heuristicScore,
          heuristicSignals: {
            queryTermMatches,
            fileNameMatches,
            pathMention,
            exactQueryMatch,
          },
        };
      })
      .sort((a, b) =>
        b.heuristicScore - a.heuristicScore
        || a.distance - b.distance
        || a.path.localeCompare(b.path),
      );
  }

  private passesHeuristicFilter(row: RankedSearchRow, similarityThreshold: number): boolean {
    const veryStrongVectorMatch = Number(row.distance) <= Math.min(similarityThreshold * 0.6, 0.2);
    if (veryStrongVectorMatch) {
      return true;
    }

    const signalCount =
      row.heuristicSignals.queryTermMatches
      + row.heuristicSignals.fileNameMatches
      + (row.heuristicSignals.pathMention ? 1 : 0)
      + (row.heuristicSignals.exactQueryMatch ? 1 : 0);

    return signalCount > 0;
  }

  private tokenizeSearchQuery(query: string): string[] {
    return Array.from(new Set(
      query
        .toLowerCase()
        .split(/[^a-zа-я0-9_./-]+/i)
        .map((term) => term.trim())
        .filter((term) => term.length >= 2),
    ));
  }

  private async getRagSearchDefaults(projectId: string): Promise<RagSearchDefaults> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        defaultModel: true,
        projectMemory: {
          select: { preferencesJson: true },
        },
      },
    });

    const preferences = (project?.projectMemory?.preferencesJson ?? {}) as Record<string, unknown>;
    const apiSettings = this.asRecord(preferences.apiSettings);
    const ragSearch = this.asRecord(preferences.ragSearch);
    const postProcessingEnabled =
      typeof ragSearch.postProcessingEnabled === 'boolean'
        ? ragSearch.postProcessingEnabled
        : true;
    const similarityThresholdEnabled =
      typeof ragSearch.similarityThresholdEnabled === 'boolean'
        ? ragSearch.similarityThresholdEnabled
        : postProcessingEnabled;
    const heuristicEnabled =
      typeof ragSearch.heuristicEnabled === 'boolean'
        ? ragSearch.heuristicEnabled
        : postProcessingEnabled;
    const rerankerEnabled =
      typeof ragSearch.rerankerEnabled === 'boolean'
        ? ragSearch.rerankerEnabled
        : false;

    const topKAfter = this.readFiniteNumber(
      ragSearch.topKAfter,
      Number(process.env.RAG_SEARCH_TOP_K_AFTER || 10),
    );
    const envTopKBefore = Number(process.env.RAG_SEARCH_TOP_K_BEFORE || Math.max(topKAfter * 4, 20));
    const topKBefore = this.readFiniteNumber(ragSearch.topKBefore, envTopKBefore);
    const similarityThreshold = this.readFiniteNumber(
      ragSearch.similarityThreshold,
      Number(process.env.RAG_SEARCH_MAX_DISTANCE || 0.45),
    );
    const rerankerTopN = this.readFiniteNumber(
      ragSearch.rerankerTopN,
      Number(process.env.RAG_RERANKER_TOP_N || Math.min(Math.max(topKAfter * 2, 10), 50)),
    );
    const rerankerMinScore = this.readFiniteNumber(
      ragSearch.rerankerMinScore,
      Number(process.env.RAG_RERANKER_MIN_SCORE || 0),
    );
    const rerankerProvider = String(
      ragSearch.rerankerProvider
      || process.env.RAG_RERANKER_PROVIDER
      || apiSettings.provider
      || 'openai',
    ).trim().toLowerCase();
    const rerankerModel = String(
      ragSearch.rerankerModel
      || process.env.RAG_RERANKER_MODEL
      || project?.defaultModel
      || 'gpt-4.1-mini',
    ).trim();
    const rerankerApiKey = String(
      ragSearch.rerankerApiKey
      || process.env.RAG_RERANKER_API_KEY
      || apiSettings.apiKey
      || '',
    ).trim();
    const rerankerBaseUrl = String(
      ragSearch.rerankerBaseUrl
      || process.env.RAG_RERANKER_BASE_URL
      || (rerankerProvider === 'openrouter'
        ? (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1')
        : (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'))
      || '',
    ).trim();
    const rerankerTimeoutMs = Math.max(
      1000,
      Math.min(
        Math.trunc(this.readFiniteNumber(ragSearch.rerankerTimeoutMs, Number(process.env.RAG_RERANKER_TIMEOUT_MS || 15000))),
        120000,
      ),
    );

    return {
      postProcessingEnabled,
      similarityThresholdEnabled,
      heuristicEnabled,
      rerankerEnabled,
      topKBefore: Math.max(topKAfter, Math.min(topKBefore, 100)),
      topKAfter: Math.min(Math.max(topKAfter, 1), 50),
      similarityThreshold: Math.min(Math.max(similarityThreshold, 0), 2),
      rerankerTopN: Math.max(1, Math.min(Math.trunc(rerankerTopN), 100)),
      rerankerMinScore: Math.min(Math.max(rerankerMinScore, 0), 1),
      rerankerConfig: {
        enabled: rerankerEnabled,
        provider: rerankerProvider,
        model: rerankerModel,
        apiKey: rerankerApiKey,
        baseUrl: rerankerBaseUrl,
        topN: Math.max(1, Math.min(Math.trunc(rerankerTopN), 100)),
        minScore: Math.min(Math.max(rerankerMinScore, 0), 1),
        timeoutMs: rerankerTimeoutMs,
      },
    };
  }

  private async logRagSearch(
    dto: Pick<RagSearchDto, 'projectId' | 'runId' | 'branchId' | 'chatId' | 'query'>,
    result: { items: SearchRow[]; meta: RagSearchMeta },
  ) {
    const selectedItems = result.items.map((item) => ({
      id: item.id,
      path: item.path,
      startLine: item.startLine,
      endLine: item.endLine,
      distance: Number(item.distance),
      heuristicScore: typeof item.heuristicScore === 'number' ? Number(item.heuristicScore) : undefined,
      rerankerScore: typeof item.rerankerScore === 'number' ? Number(item.rerankerScore) : undefined,
      rerankerReason: item.rerankerReason || undefined,
    }));

    await this.prisma.promptLog.create({
      data: {
        projectId: dto.projectId,
        runId: dto.runId || null,
        branchId: dto.branchId || null,
        chatId: dto.chatId || null,
        step: 'rag_search',
        model: this.embeddingProvider.name,
        systemPrompt: 'RAG retrieval audit log',
        messagesJson: [
          {
            role: 'system',
            query: dto.query,
            runId: dto.runId || null,
            branchId: dto.branchId || null,
            chatId: dto.chatId || null,
            retrieval: result.meta,
            selectedItems,
          },
        ] as Prisma.InputJsonValue,
        response: JSON.stringify({
          query: dto.query,
          runId: dto.runId || null,
          branchId: dto.branchId || null,
          chatId: dto.chatId || null,
          meta: result.meta,
          selectedItems,
        }),
        durationMs: null,
      },
    }).catch(() => undefined);
  }

  private readFiniteNumber(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  private async getDefaultExternalSource(projectId: string) {
    const source = await this.prisma.knowledgeSource.findFirst({
      where: {
        projectId,
        kind: 'ide',
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!source) {
      throw new NotFoundException(
        `No IDE knowledge source configured for project ${projectId}`,
      );
    }
    return source;
  }

  private normalizeExternalFile(dto: ExternalRagFileDto) {
    const path = dto.path.trim();
    const content = dto.content;
    return {
      path,
      content,
      language: dto.language?.trim() || this.chunker.detectLanguage(path),
    };
  }

  private sha256(text: string): string {
    return createHash('sha256').update(text).digest('hex');
  }

  private generateProjectApiKey(): string {
    return `ragpk_${randomBytes(24).toString('hex')}`;
  }

  private asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  }

  private normalizeProvider(provider?: string): string {
    return String(provider || 'ide')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      || 'ide';
  }

  private buildExternalProjectSlug(provider: string, externalProjectId: string): string {
    const raw = `${provider}-${externalProjectId}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `rag-${raw}`.slice(0, 80).replace(/-+$/g, '') || 'rag-external-project';
  }

  private async insertChunkWithEmbedding(
    fileId: string,
    projectId: string,
    chunk: IngestChunkDto,
    embeddingModel: string,
  ) {
    const chunkId = await this.prisma.$queryRawUnsafe<{ id: string }[]>(
      `
      INSERT INTO rag_chunks
        (id, "fileId", "projectId", type, "symbolName", "startLine", "endLine", content, "contentHash", "createdAt", "updatedAt")
      VALUES
        (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, now(), now())
      RETURNING id
      `,
      fileId,
      projectId,
      chunk.type,
      chunk.symbolName ?? null,
      chunk.startLine,
      chunk.endLine,
      chunk.content,
      chunk.contentHash,
    );
    const id = chunkId[0].id;

    await this.prisma.$executeRawUnsafe(
      `
      INSERT INTO rag_embeddings
        (id, "chunkId", "projectId", model, dim, vector, "createdAt")
      VALUES
        (gen_random_uuid(), $1, $2, $3, $4, $5::vector, now())
      `,
      id,
      projectId,
      embeddingModel,
      chunk.embedding.length,
      this.toVectorLiteral(chunk.embedding),
    );

    return id;
  }

  private toVectorLiteral(vector: number[]): string {
    return `[${vector.join(',')}]`;
  }
}
