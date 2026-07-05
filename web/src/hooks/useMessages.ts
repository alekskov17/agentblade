import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useAppStore } from "@/store";
import type { Message, Run } from "@/types";

const VISIBLE_MESSAGE_KINDS = new Set([
  "message",
  "validation",
  "workflow_waiting",
  "workflow_blocked",
]);

export function isVisibleChatMessage(message: Message) {
  if (message.role === "user") return true;
  const kind = String(message.kind || "message").trim() || "message";
  return VISIBLE_MESSAGE_KINDS.has(kind);
}

export function useMessages(branchId: string | null) {
  return useQuery({
    queryKey: ["messages", branchId],
    queryFn: () =>
      api.get<{ items: Message[] }>(`/messages?branchId=${branchId}`).then((r) => r.items),
    enabled: !!branchId,
    staleTime: 5_000,
  });
}

export function invalidateBranch(qc: ReturnType<typeof useQueryClient>, branchId: string) {
  qc.invalidateQueries({ queryKey: ["messages", branchId] });
  qc.invalidateQueries({ queryKey: ["runs", branchId] });
  qc.invalidateQueries({ queryKey: ["tasks", branchId] });
  qc.invalidateQueries({ queryKey: ["branches"] });
}

export function useSendMessage() {
  const qc = useQueryClient();
  const { selectedProjectId, selectedChatId, selectedBranchId, setComposerState } = useAppStore();

  return useMutation({
    mutationFn: async (contentText: string) => {
      if (!selectedBranchId || !selectedProjectId || !selectedChatId) {
        throw new Error("Choose project, chat and branch first.");
      }
      setComposerState("queued", "Отправляем сообщение...");
      await api.post<Message>("/messages", { branchId: selectedBranchId, role: "user", contentText });
      setComposerState("queued", "Запускаем агента...");
      await api.post<Run>("/runs", { projectId: selectedProjectId, chatId: selectedChatId, branchId: selectedBranchId });
      setComposerState("running", "Агент обрабатывает сообщение...");
    },
    onSettled: () => { if (selectedBranchId) invalidateBranch(qc, selectedBranchId); },
    onError: () => { setComposerState("idle"); },
  });
}

export function useDeleteMessage() {
  const qc = useQueryClient();
  const { selectedBranchId } = useAppStore();
  return useMutation({
    mutationFn: (messageId: string) => api.delete<Message>(`/messages/${messageId}`),
    onSuccess: () => { if (selectedBranchId) invalidateBranch(qc, selectedBranchId); },
  });
}
