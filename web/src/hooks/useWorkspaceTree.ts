import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useAppStore } from "@/store";
import type { WorkspaceFile, WorkspaceTree, WorkspaceUploadResult } from "@/types";

export function useWorkspaceTree(projectId: string | null) {
  return useQuery({
    queryKey: ["workspace-tree", projectId],
    queryFn: () => api.get<WorkspaceTree>(`/projects/${projectId}/workspace/tree`),
    enabled: !!projectId,
    staleTime: 15_000,
  });
}

export function useRefreshWorkspaceTree() {
  const qc = useQueryClient();
  const { selectedProjectId } = useAppStore();

  return {
    refresh: () => qc.invalidateQueries({ queryKey: ["workspace-tree", selectedProjectId] }),
  };
}

export function useWorkspaceFile(projectId: string | null, filePath: string | null) {
  return useQuery({
    queryKey: ["workspace-file", projectId, filePath],
    queryFn: () =>
      api.get<WorkspaceFile>(
        `/projects/${projectId}/workspace/file?path=${encodeURIComponent(filePath || "")}`,
      ),
    enabled: !!projectId && !!filePath,
    staleTime: 15_000,
  });
}

export function useDeleteWorkspaceFile() {
  const qc = useQueryClient();
  const { selectedProjectId } = useAppStore();
  return useMutation({
    mutationFn: (filePath: string) =>
      api.delete(`/projects/${selectedProjectId}/workspace/file?path=${encodeURIComponent(filePath)}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["workspace-tree", selectedProjectId] });
      qc.invalidateQueries({ queryKey: ["workspace-file", selectedProjectId] });
    },
  });
}

export function useUploadWorkspaceFile() {
  const qc = useQueryClient();
  const { selectedProjectId } = useAppStore();

  return useMutation({
    mutationFn: (payload: { fileName: string; directoryPath?: string; contentBase64: string }) =>
      api.post<WorkspaceUploadResult>(`/projects/${selectedProjectId}/workspace/file`, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["workspace-tree", selectedProjectId] });
      qc.invalidateQueries({ queryKey: ["workspace-file", selectedProjectId] });
    },
  });
}
