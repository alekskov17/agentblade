export interface Project {
  id: string;
  name: string;
  slug: string;
  description?: string;
  defaultModel: string;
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
    workingRules?: string;
    responseStyle?: string;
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

export interface TaskWorkflowDefinition {
  id: string;
  name: string;
  slug: string;
  description?: string;
  projectId?: string;
  graphJson?: unknown;
  topLevelStateMapJson?: unknown;
  version?: number;
  isPublished?: boolean;
}

export interface TaskWorkflowExecution {
  id: string;
  workflowId: string;
  status: string;
  currentNodeKey?: string;
  createdAt: string;
  updatedAt: string;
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

export interface ScheduledJob {
  id: string;
  projectId: string;
  cronExpression?: string;
  status: string;
  createdAt: string;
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
