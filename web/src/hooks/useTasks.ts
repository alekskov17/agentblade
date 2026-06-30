import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Task } from "@/types";

export function useTasks(branchId: string | null) {
  return useQuery({
    queryKey: ["tasks", branchId],
    queryFn: () =>
      api.get<{ items: Task[] }>(`/tasks?branchId=${branchId}`).then((r) => r.items),
    enabled: !!branchId,
    staleTime: 5_000,
  });
}
