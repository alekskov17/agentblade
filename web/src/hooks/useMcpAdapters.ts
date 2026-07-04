import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { McpAdapter } from "@/types";

export function useMcpAdapters() {
  return useQuery({
    queryKey: ["mcp-adapters"],
    queryFn: () => api.get<{ items: McpAdapter[] }>("/mcp-adapters").then((r) => r.items),
    staleTime: 15_000,
  });
}

export function useSaveMcpAdapter(adapterId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      adapterId
        ? api.patch<McpAdapter>(`/mcp-adapters/${adapterId}`, data)
        : api.post<McpAdapter>("/mcp-adapters", data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mcp-adapters"] });
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useDeleteMcpAdapter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (adapterId: string) => api.delete(`/mcp-adapters/${adapterId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mcp-adapters"] });
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useToggleMcpAdapterAttached(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (adapterId: string) =>
      api.post(`/projects/${projectId}/mcp-adapters/${adapterId}/toggle`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}
