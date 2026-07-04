import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useAppStore } from "@/store";
import { invalidateBranch } from "@/hooks/useMessages";
import type { Task, Run } from "@/types";

export function useTasks(branchId: string | null) {
  return useQuery({
    queryKey: ["tasks", branchId],
    queryFn: () =>
      api.get<{ items: Task[] }>(`/tasks?branchId=${branchId}`).then((r) => r.items),
    enabled: !!branchId,
    staleTime: 5_000,
  });
}

export function useUpdateTaskStage() {
  const qc = useQueryClient();
  const { selectedBranchId } = useAppStore();
  return useMutation({
    mutationFn: ({ taskId, stage }: { taskId: string; stage: string }) =>
      api.patch<Task>(`/tasks/${taskId}`, { stage }),
    onSuccess: () => { if (selectedBranchId) invalidateBranch(qc, selectedBranchId); },
  });
}

export function usePauseTask() {
  const qc = useQueryClient();
  const { selectedBranchId } = useAppStore();
  return useMutation({
    mutationFn: (taskId: string) => api.post(`/tasks/${taskId}/pause`, {}),
    onSuccess: () => { if (selectedBranchId) invalidateBranch(qc, selectedBranchId); },
  });
}

export function useResumeTask() {
  const qc = useQueryClient();
  const { selectedProjectId, selectedChatId, selectedBranchId, setComposerState } = useAppStore();
  return useMutation({
    mutationFn: async (taskId: string) => {
      await api.post(`/tasks/${taskId}/resume`, {});
      if (selectedProjectId && selectedChatId && selectedBranchId) {
        setComposerState("queued", "Задача возобновлена. Продолжаем выполнение...");
        await api.post<Run>("/runs", { projectId: selectedProjectId, chatId: selectedChatId, branchId: selectedBranchId });
        setComposerState("running", "Агент продолжает выполнение после паузы...");
      }
    },
    onSettled: () => { if (selectedBranchId) invalidateBranch(qc, selectedBranchId); },
    onError: () => setComposerState("idle"),
  });
}
