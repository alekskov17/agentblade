import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useAppStore } from "@/store";
import type { Project } from "@/types";

export function useProjects() {
  return useQuery({
    queryKey: ["projects"],
    queryFn: () =>
      api.get<{ items: Project[] } | Project[]>("/projects").then((r) =>
        Array.isArray(r) ? r : r.items,
      ),
    staleTime: 30_000,
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  const { setSelectedProject } = useAppStore();
  return useMutation({
    mutationFn: ({ name, slug, description }: { name: string; slug: string; description?: string }) =>
      api.post<{ id: string }>("/projects", { name, slug, description }),
    onSuccess: (project) => {
      setSelectedProject(project.id);
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useSaveProjectMemory(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (memory: Record<string, unknown>) =>
      api.patch<Project>(`/projects/${projectId}/memory`, memory),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["projects"] }); },
  });
}

export function useSaveProjectSettings(projectId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: Record<string, unknown>) =>
      api.patch<Project>(`/projects/${projectId}/settings`, settings),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["projects"] }); },
  });
}
