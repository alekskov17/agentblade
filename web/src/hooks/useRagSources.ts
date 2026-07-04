import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";

export interface KnowledgeSource {
  id: string;
  projectId: string;
  kind: string;
  rootPath: string;
  status: "pending" | "indexing" | "ready" | "failed";
  lastIndexedAt: string | null;
  lastErrorText: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RagSourceDiagnosticItem {
  path: string;
  extension: string;
  sizeBytes: number;
  reason: string;
}

export interface RagSourceDetail extends KnowledgeSource {
  indexedFileCount: number;
  diagnostics: {
    rootResolvedPath: string;
    exists: boolean;
    errorText: string | null;
    discoveredCount: number;
    indexedCount: number;
    skippedCount: number;
    pendingCount: number;
    byReason: Record<string, number>;
    indexed: RagSourceDiagnosticItem[];
    skipped: RagSourceDiagnosticItem[];
    pending: RagSourceDiagnosticItem[];
  };
}

export interface IndexedFile {
  path: string;
  contentHash: string;
}

export function useRagSources(projectId: string | null) {
  return useQuery({
    queryKey: ["rag-sources", projectId],
    queryFn: () => api.get<{ items: KnowledgeSource[] }>(`/rag/sources?projectId=${projectId}`).then((r) => r.items),
    enabled: !!projectId,
    refetchInterval: (query) => {
      const sources = query.state.data;
      const hasIndexing = sources?.some((s) => s.status === "indexing");
      return hasIndexing ? 3000 : false;
    },
  });
}

export function useRagSourceFiles(sourceId: string | null) {
  return useQuery({
    queryKey: ["rag-source-files", sourceId],
    queryFn: () => api.get<{ items: IndexedFile[] }>(`/rag/sources/${sourceId}/files`).then((r) => r.items),
    enabled: !!sourceId,
  });
}

export function useRagSourceDetail(sourceId: string | null) {
  return useQuery({
    queryKey: ["rag-source-detail", sourceId],
    queryFn: () => api.get<RagSourceDetail>(`/rag/sources/${sourceId}`),
    enabled: !!sourceId,
  });
}

export function useCreateRagSource(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { rootPath: string; kind?: string }) =>
      api.post<KnowledgeSource>("/rag/sources", { ...data, projectId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rag-sources", projectId] }),
  });
}

export function useEnqueueRagIndex() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sourceId: string) =>
      api.post<{ queued: boolean }>(`/rag/sources/${sourceId}/index`, {}),
    onSuccess: (_data, sourceId) => {
      qc.invalidateQueries({ queryKey: ["rag-sources"] });
      qc.invalidateQueries({ queryKey: ["rag-source-files", sourceId] });
      qc.invalidateQueries({ queryKey: ["rag-source-detail", sourceId] });
    },
  });
}

export function useDeleteRagSource(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sourceId: string) =>
      api.delete(`/rag/sources/${sourceId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rag-sources", projectId] }),
  });
}
