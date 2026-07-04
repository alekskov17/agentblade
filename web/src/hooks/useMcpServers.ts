import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { McpServer } from "@/types";

export function useSaveMcpServer(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ serverName, data }: { serverName: string | null; data: Partial<McpServer> }) =>
      serverName
        ? api.patch<McpServer>(`/projects/${projectId}/mcp-servers/${encodeURIComponent(serverName)}`, data)
        : api.post<McpServer>(`/projects/${projectId}/mcp-servers`, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useDeleteMcpServer(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (serverName: string) =>
      api.delete(`/projects/${projectId}/mcp-servers/${encodeURIComponent(serverName)}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useToggleMcpServer(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (serverName: string) =>
      api.post(`/projects/${projectId}/mcp-servers/${encodeURIComponent(serverName)}/toggle`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}

export function useTestMcpServer(projectId: string | null) {
  return useMutation({
    mutationFn: async (serverName: string) => {
      const catalog = await api.get<{
        tools: unknown[];
        resources: unknown[];
        prompts: unknown[];
        connection: unknown;
        server: unknown;
      }>(`/projects/${projectId}/mcp/servers/${encodeURIComponent(serverName)}/catalog`);
      return { catalog };
    },
  });
}
