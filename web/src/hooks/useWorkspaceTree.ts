import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { WorkspaceTree } from "@/types";

export function useWorkspaceTree(projectId: string | null) {
  return useQuery({
    queryKey: ["workspace-tree", projectId],
    queryFn: () => api.get<WorkspaceTree>(`/projects/${projectId}/workspace/tree`),
    enabled: !!projectId,
    staleTime: 15_000,
  });
}
