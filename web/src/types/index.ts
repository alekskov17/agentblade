export interface Project {
  id: string;
  name: string;
  slug: string;
  defaultModel: string;
  policyMode: string;
  defaultContextStrategy: string;
  enableContextCompression: boolean;
  defaultRecentMessagesLimit: number;
  workspace?: {
    rootPath?: string;
    storageDriver?: string;
    runtimeProfile?: string;
    status?: string;
  };
  projectMemory?: {
    version?: number;
    preferencesJson?: Record<string, unknown>;
    projectDecisionsJson?: unknown[];
    knowledgeJson?: unknown[];
  };
}

export interface Chat {
  id: string;
  title?: string;
  projectId: string;
  branchId: string;
  createdAt: string;
}

export interface Branch {
  id: string;
  name: string;
  projectId: string;
  isDefault: boolean;
}

export interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  kind: string;
  contentText: string;
  runId?: string;
  chatId: string;
  createdAt: string;
}

export interface Run {
  id: string;
  status: string;
  chatId: string;
  projectId: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceTreeItem {
  name: string;
  path: string;
  type: "file" | "directory";
  children?: WorkspaceTreeItem[];
}

export interface WorkspaceTree {
  projectId: string;
  rootPath: string;
  exists: boolean;
  source: string;
  items: WorkspaceTreeItem[];
}
