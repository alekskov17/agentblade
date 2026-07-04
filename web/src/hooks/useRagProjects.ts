import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { RagProjectStats } from "@/types";

export function useRagProjects() {
  return useQuery({
    queryKey: ["rag-projects"],
    queryFn: () =>
      api.get<{ items: RagProjectStats[] }>("/rag/projects").then((r) => r.items),
    refetchInterval: 5000,
  });
}

export function useRagProject(projectId: string | null) {
  return useQuery({
    queryKey: ["rag-project", projectId],
    queryFn: () => api.get<RagProjectStats>(`/rag/projects/${projectId}`),
    enabled: !!projectId,
    refetchInterval: 5000,
  });
}

export function useSetRagProjectKey(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectApiKey: string) =>
      api.post<{ updated: boolean; hasProjectApiKey: boolean }>(
        `/rag/projects/${projectId}/external-auth`,
        { projectApiKey },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["rag-projects"] });
      qc.invalidateQueries({ queryKey: ["rag-project", projectId] });
    },
  });
}

export function useRegenerateRagProjectKey(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api.post<{ generated: boolean; projectApiKey: string }>(
        `/rag/projects/${projectId}/external-auth/regenerate`,
        {},
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["rag-projects"] });
      qc.invalidateQueries({ queryKey: ["rag-project", projectId] });
    },
  });
}

export function useClearRagProjectKey(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<{ cleared: boolean }>(`/rag/projects/${projectId}/external-auth`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["rag-projects"] });
      qc.invalidateQueries({ queryKey: ["rag-project", projectId] });
    },
  });
}

export function useUpdateRagProjectMetadata(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      name?: string;
      slug?: string;
      description?: string;
      provider?: string;
      externalProjectId?: string;
      rootPath?: string;
    }) => api.post<RagProjectStats>(`/rag/projects/${projectId}/metadata`, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["rag-projects"] });
      qc.invalidateQueries({ queryKey: ["rag-project", projectId] });
    },
  });
}
