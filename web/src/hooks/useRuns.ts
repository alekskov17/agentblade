import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Run } from "@/types";

function isActiveRun(run: Run) {
  return run.status === "queued" || run.status === "running";
}

export function useRuns(branchId: string | null) {
  return useQuery({
    queryKey: ["runs", branchId],
    queryFn: () =>
      api.get<{ items: Run[] }>(`/runs?branchId=${branchId}`).then((r) => r.items),
    enabled: !!branchId,
    // Poll fast when a run is active, slow otherwise
    refetchInterval: (query) => {
      const runs = query.state.data;
      if (!runs) return 3_000;
      return runs.some(isActiveRun) ? 1_200 : 3_000;
    },
    staleTime: 1_000,
  });
}

export function hasActiveRun(runs: Run[] | undefined): boolean {
  return !!runs?.some(isActiveRun);
}
