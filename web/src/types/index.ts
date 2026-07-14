export interface Project {
  id: string;
  name: string;
  slug: string;
  description?: string;
  defaultModel: string;
  defaultTemperature: number | string;
  defaultMaxTokens: number;
  defaultSystemPrompt?: string;
  apiProvider?: string;
  policyMode: string;
  defaultContextStrategy: string;
  enableContextCompression: boolean;
  defaultRecentMessagesLimit: number;
  userProfile?: UserProfile;
  activeTaskWorkflowDefinition?: TaskWorkflowDefinition | null;
  workspace?: {
    rootPath?: string;
    storageDriver?: string;
    runtimeProfile?: string;
    status?: string;
  };
  projectMemory?: ProjectMemory;
}

export interface ProjectMemory {
  version?: number;
  profileJson?: {
    projectBrief?: string;
    promptNotes?: string;
    invariants?: string;
  };
  preferencesJson?: {
    apiSettings?: {
      provider?: string;
      apiKey?: string;
      baseUrl?: string;
      contextWindow?: number;
      topP?: number;
      topK?: number;
      repeatPenalty?: number;
      seed?: number;
      systemPromptMode?: "compact" | "full";
    };
    workingRules?: string;
    responseStyle?: string;
    ragSearch?: {
      postProcessingEnabled?: boolean;
      similarityThresholdEnabled?: boolean;
      heuristicEnabled?: boolean;
      rerankerEnabled?: boolean;
      alwaysUseForChat?: boolean;
      topKBefore?: number;
      topKAfter?: number;
      similarityThreshold?: number;
      rerankerTopN?: number;
      rerankerMinScore?: number;
      rerankerProvider?: string;
      rerankerModel?: string;
      rerankerBaseUrl?: string;
      rerankerTimeoutMs?: number;
    };
    mcpServers?: McpServer[];
    mcpServersManual?: McpServer[];
    mcpServersGenerated?: McpServer[];
    mcpAdapterIds?: string[];
  };
  projectDecisionsJson?: unknown[];
  knowledgeJson?: unknown[];
}

export interface Chat {
  id: string;
  title?: string;
  projectId: string;
  branchId?: string;
  createdAt: string;
}

export interface Branch {
  id: string;
  title?: string;
  name?: string;
  chatId: string;
  projectId?: string;
  isDefault?: boolean;
  workingMemoryGoal?: string;
  workingMemoryCurrentTask?: string;
  workingMemoryConstraintsJson?: unknown[];
  workingMemoryDecisionsJson?: unknown[];
  workingMemoryFactsJson?: Record<string, unknown>;
  workingMemoryNotesJson?: unknown[];
  shortTermSummary?: string;
  createdAt?: string;
}

export interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  kind?: string;
  contentText: string;
  runId?: string;
  branchId?: string;
  chatId?: string;
  createdAt: string;
  tokenCountEstimate?: number | null;
  metadataJson?: {
    modelMetrics?: {
      provider?: string;
      model?: string;
      durationMs?: number;
      promptDurationMs?: number;
      generationDurationMs?: number;
      inputTokens?: number;
      outputTokens?: number;
      totalTokens?: number;
    };
  };
}

export interface Run {
  id: string;
  status: "queued" | "running" | "completed" | "failed" | "paused";
  workerPhase?: string;
  taskId?: string;
  branchId?: string;
  chatId?: string;
  projectId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  stage: "planning" | "execution" | "validation" | "done" | "blocked" | "paused" | "failed";
  status: "active" | "done" | "blocked" | "paused" | "failed";
  currentStep?: string;
  expectedAction?: string;
  branchId?: string;
  steps?: TaskStep[];
}

export interface TaskStep {
  stage: string;
  status: string;
}

export interface UserProfile {
  id: string;
  name: string;
  description?: string;
  identityJson?: Record<string, unknown>;
  preferencesJson?: Record<string, unknown>;
  constraintsJson?: Record<string, unknown>;
}

export interface McpServer {
  name: string;
  transport: string;
  enabled: boolean;
  allowWriteTools: boolean;
  command?: string;
  args?: string[];
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  env?: Record<string, string>;
  timeoutMs?: number;
  sourceType?: string;
  sourceAdapterId?: string;
  sourceAdapterName?: string;
  contextHint?: string;
}

export interface McpAdapter {
  id: string;
  name: string;
  kind: string;
  status: string;
  baseUrl?: string;
  schemaUrl?: string;
  authType?: string;
  readOnly?: boolean;
  headersJson?: Record<string, string>;
  settingsJson?: Record<string, unknown>;
  notes?: string;
}

export interface TaskWorkflowVersion {
  id: string;
  definitionId: string;
  versionNo: number;
  status: "draft" | "published";
  graphJson?: unknown;
  topLevelStateMapJson?: unknown;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskWorkflowDefinition {
  id: string;
  name: string;
  slug: string;
  description?: string;
  projectId?: string;
  status?: string;
  currentVersionNo?: number;
  activeVersionId?: string;
  activeVersion?: TaskWorkflowVersion;
  versions?: TaskWorkflowVersion[];
  // legacy compat fields (may be absent)
  graphJson?: unknown;
  topLevelStateMapJson?: unknown;
  isPublished?: boolean;
}

export interface TaskWorkflowExecution {
  id: string;
  workflowId?: string;
  workflowDefinitionId?: string;
  workflowVersionId?: string;
  taskId?: string;
  runId?: string;
  status: string;
  currentNodeKey?: string;
  waitingReason?: string | null;
  stateJson?: Record<string, unknown>;
  resultJson?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface TaskWorkflowValidationResult {
  canPublish: boolean;
  issueCount: number;
  issues: string[];
  normalizedGraphJson?: unknown;
  normalizedTopLevelStateMapJson?: unknown;
}

export interface GeneratedTaskWorkflow {
  workflowName: string;
  workflowSlug: string;
  description?: string;
  generationMode: string;
  generationSummary: string;
  rationale: string;
  graphJson: Record<string, unknown>;
  topLevelStateMapJson: Record<string, unknown>;
  validation: TaskWorkflowValidationResult;
}

export interface WorkspaceTreeNode {
  name: string;
  path: string;
  type: "file" | "directory";
  children?: WorkspaceTreeNode[];
}

export interface WorkspaceTree {
  projectId: string;
  rootPath: string;
  exists: boolean;
  source: string;
  items: WorkspaceTreeNode[];
}

export interface WorkspaceFile {
  projectId: string;
  path: string;
  exists: boolean;
  source: string;
  contentText: string;
}

export interface WorkspaceUploadResult {
  projectId: string;
  path: string;
  fileName: string;
  directoryPath: string;
  bytes: number;
  uploaded: boolean;
  overwritten: boolean;
}

export interface ScheduledJob {
  id: string;
  projectId: string;
  cronExpression?: string;
  status: string;
  createdAt: string;
}

export interface RagSourceStats {
  id: string;
  kind: string;
  rootPath: string;
  status: "pending" | "indexing" | "ready" | "failed" | string;
  lastIndexedAt: string | null;
  lastErrorText: string | null;
  indexedFileCount: number;
  deletedFileCount: number;
  chunkCount: number;
  updatedAt: string;
}

export interface RagProjectStats {
  projectId: string;
  name: string;
  slug: string;
  description?: string;
  workspace: {
    rootPath?: string | null;
    runtimeProfile?: string | null;
    status?: string | null;
  } | null;
  sourceCount: number;
  sourceStatuses: {
    pending: number;
    indexing: number;
    ready: number;
    failed: number;
  };
  indexedFileCount: number;
  deletedFileCount: number;
  chunkCount: number;
  embeddingCount: number;
  lastIndexedAt: string | null;
  externalAuth: {
    provider: string;
    externalProjectId: string;
    hasProjectApiKey: boolean;
    usesFallbackExternalProjectId: boolean;
  };
  sources: RagSourceStats[];
}

export type ComposerMode = "idle" | "queued" | "running";

export interface ComposerState {
  mode: ComposerMode;
  text: string;
}

export interface SlidePanel {
  open: boolean;
  kind: string | null;
  payload: Record<string, unknown> | null;
}
