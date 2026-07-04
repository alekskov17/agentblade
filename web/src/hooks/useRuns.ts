import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useAppStore } from "@/store";
import { invalidateBranch } from "@/hooks/useMessages";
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

export function useCreateRun() {
  const qc = useQueryClient();
  const { selectedProjectId, selectedChatId, selectedBranchId, setComposerState } = useAppStore();

  return useMutation({
    mutationFn: async () => {
      if (!selectedProjectId || !selectedChatId || !selectedBranchId) {
        throw new Error("Choose project, chat and branch first.");
      }
      setComposerState("queued", "Запускаем повторную обработку...");
      await api.post<Run>("/runs", { projectId: selectedProjectId, chatId: selectedChatId, branchId: selectedBranchId });
      setComposerState("running", "Агент обрабатывает ветку...");
    },
    onSettled: () => { if (selectedBranchId) invalidateBranch(qc, selectedBranchId); },
    onError: () => setComposerState("idle"),
  });
}
