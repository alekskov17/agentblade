import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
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
