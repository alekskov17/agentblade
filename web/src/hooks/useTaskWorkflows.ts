import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type {
  GeneratedTaskWorkflow,
  TaskWorkflowDefinition,
  TaskWorkflowExecution,
  TaskWorkflowValidationResult,
} from "@/types";

// ── List / single ─────────────────────────────────────────────────────────────

export function useTaskWorkflows(projectId: string | null) {
  return useQuery({
    queryKey: ["task-workflows", projectId],
    queryFn: () =>
      api.get<{ items: TaskWorkflowDefinition[] }>(`/task-workflows?projectId=${projectId}`).then((r) => r.items),
    enabled: !!projectId,
    staleTime: 15_000,
  });
}

export function useWorkflowById(workflowId: string | null) {
  return useQuery({
    queryKey: ["workflow-by-id", workflowId],
    queryFn: () => api.get<TaskWorkflowDefinition>(`/task-workflows/${workflowId}`),
    enabled: !!workflowId,
    staleTime: 15_000,
  });
}

export function useTaskWorkflowExecutions(workflowId: string | null) {
  return useQuery({
    queryKey: ["task-workflow-executions", workflowId],
    queryFn: () =>
      api.get<{ items: TaskWorkflowExecution[] }>(`/task-workflows/${workflowId}/executions`).then((r) => r.items),
    enabled: !!workflowId,
    staleTime: 10_000,
  });
}

// ── MCP data for builder page ─────────────────────────────────────────────────

export interface McpCatalogTool {
  name: string;
  description?: string;
  readOnly?: boolean;
}

export interface McpBuilderData {
  servers: { name: string; enabled: boolean; allowWriteTools: boolean; transport: string }[];
  catalogs: Record<string, McpCatalogTool[]>;
}

export function useWorkflowBuilderMcp(projectId: string | null) {
  return useQuery<McpBuilderData>({
    queryKey: ["workflow-builder-mcp", projectId],
    queryFn: async () => {
      if (!projectId) return { servers: [], catalogs: {} };
      const project = await api.get<{ projectMemory?: { preferencesJson?: { mcpServers?: unknown[] } } }>(`/projects/${projectId}`);
      const rawServers = (project.projectMemory?.preferencesJson?.mcpServers ?? []) as Array<{
        name?: string; enabled?: boolean; allowWriteTools?: boolean; transport?: string;
      }>;
      const active = rawServers.filter((s) => s.enabled !== false);
      const catalogs: Record<string, McpCatalogTool[]> = {};
      await Promise.all(
        active.map(async (s) => {
          const name = String(s.name ?? "").trim();
          if (!name) return;
          try {
            const r = await api.get<{ tools?: McpCatalogTool[] }>(
              `/projects/${projectId}/mcp/servers/${encodeURIComponent(name)}/catalog`
            );
            catalogs[name] = Array.isArray(r.tools) ? r.tools : [];
          } catch {
            catalogs[name] = [];
          }
        })
      );
      return {
        servers: active.map((s) => ({
          name: String(s.name ?? ""),
          enabled: s.enabled !== false,
          allowWriteTools: Boolean(s.allowWriteTools),
          transport: String(s.transport ?? ""),
        })),
        catalogs,
      };
    },
    enabled: !!projectId,
    staleTime: 60_000,
  });
}

// ── Mutations (project-scoped, used in panels/slides) ────────────────────────

export function useCreateTaskWorkflow(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api.post<TaskWorkflowDefinition>("/task-workflows", {
        projectId,
        name: "New Workflow",
        slug: `workflow-${Date.now()}`,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["task-workflows", projectId] }),
  });
}

export function useSaveTaskWorkflow(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<TaskWorkflowDefinition> }) =>
      api.patch<TaskWorkflowDefinition>(`/task-workflows/${id}`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["task-workflows", projectId] });
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function usePublishTaskWorkflow(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<TaskWorkflowDefinition>(`/task-workflows/${id}/publish`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["task-workflows", projectId] }),
  });
}

export function useAssignTaskWorkflow(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (workflowId: string) =>
      api.post(`/task-workflows/${workflowId}/assign`, { projectId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useDeleteTaskWorkflow(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/task-workflows/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["task-workflows", projectId] }),
  });
}

export function useSubmitWorkflowUserInput() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ executionId, userInput }: { executionId: string; userInput: string }) =>
      api.post(`/task-workflows/executions/${executionId}/submit-input`, { contentText: userInput }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["task-workflow-executions"] });
      qc.invalidateQueries({ queryKey: ["runs"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

// ── Mutations (workflow-id-scoped, used in WorkflowBuilderPage) ───────────────

export function useSaveWorkflow(workflowId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<TaskWorkflowDefinition>) =>
      api.patch<TaskWorkflowDefinition>(`/task-workflows/${workflowId}`, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["workflow-by-id", workflowId] }),
  });
}

export function usePublishWorkflow(workflowId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post(`/task-workflows/${workflowId}/publish`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["workflow-by-id", workflowId] }),
  });
}

export function useAssignWorkflow(workflowId: string | null) {
  return useMutation({
    mutationFn: (projectId: string) =>
      api.post(`/task-workflows/${workflowId}/assign`, { projectId }),
  });
}

export function useGenerateDynamicWorkflow() {
  return useMutation({
    mutationFn: (payload: {
      projectId?: string;
      taskText: string;
      workflowName?: string;
      workflowSlug?: string;
      description?: string;
      maxNodes?: number;
      requireUserApproval?: boolean;
      requireValidationBeforeFinish?: boolean;
    }) => api.post<GeneratedTaskWorkflow>("/task-workflows/generate", payload),
  });
}

export function useValidateWorkflowGraph() {
  return useMutation({
    mutationFn: (payload: {
      graphJson: Record<string, unknown>;
      topLevelStateMapJson?: Record<string, unknown>;
    }) => api.post<TaskWorkflowValidationResult>("/task-workflows/validate", payload),
  });
}
