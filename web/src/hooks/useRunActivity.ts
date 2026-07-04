import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";

interface RunActivity {
  message: string | null;
  ts: number | null;
}

export function useRunActivity(runId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["run-activity", runId],
    queryFn: () => api.get<RunActivity>(`/runs/${runId}/activity`),
    enabled: !!runId && enabled,
    refetchInterval: 1_200,
    staleTime: 500,
  });
}
