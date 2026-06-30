import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useAppStore } from "@/store";
import type { Chat, Branch, Message, Run, Task } from "@/types";

function invalidateBranch(qc: ReturnType<typeof useQueryClient>, branchId: string) {
  qc.invalidateQueries({ queryKey: ["messages", branchId] });
  qc.invalidateQueries({ queryKey: ["runs", branchId] });
  qc.invalidateQueries({ queryKey: ["tasks", branchId] });
}

// ── Send message + start run ──────────────────────────────────────────────────

export function useSendMessage() {
  const qc = useQueryClient();
  const { selectedProjectId, selectedChatId, selectedBranchId, setComposerState } = useAppStore();

  return useMutation({
    mutationFn: async (contentText: string) => {
      if (!selectedBranchId || !selectedProjectId || !selectedChatId) {
        throw new Error("Choose project, chat and branch first.");
      }

      setComposerState("queued", "Отправляем сообщение...");

      await api.post<Message>("/messages", {
        branchId: selectedBranchId,
        role: "user",
        contentText,
      });

      setComposerState("queued", "Запускаем агента...");

      await api.post<Run>("/runs", {
        projectId: selectedProjectId,
        chatId: selectedChatId,
        branchId: selectedBranchId,
      });

      setComposerState("running", "Агент обрабатывает сообщение...");
    },
    onSettled: () => {
      if (selectedBranchId) invalidateBranch(qc, selectedBranchId);
    },
    onError: () => {
      setComposerState("idle");
    },
  });
}

// ── Create run (re-run without new message) ───────────────────────────────────

export function useCreateRun() {
  const qc = useQueryClient();
  const { selectedProjectId, selectedChatId, selectedBranchId, setComposerState } = useAppStore();

  return useMutation({
    mutationFn: async () => {
      if (!selectedProjectId || !selectedChatId || !selectedBranchId) {
        throw new Error("Choose project, chat and branch first.");
      }

      setComposerState("queued", "Запускаем повторную обработку...");
      await api.post<Run>("/runs", {
        projectId: selectedProjectId,
        chatId: selectedChatId,
        branchId: selectedBranchId,
      });
      setComposerState("running", "Агент обрабатывает ветку...");
    },
    onSettled: () => {
      if (selectedBranchId) invalidateBranch(qc, selectedBranchId);
    },
    onError: () => setComposerState("idle"),
  });
}

// ── Chat CRUD ─────────────────────────────────────────────────────────────────

export function useCreateChat() {
  const qc = useQueryClient();
  const { selectedProjectId, setSelectedChat, setSelectedBranch } = useAppStore();

  return useMutation({
    mutationFn: async (title: string) => {
      if (!selectedProjectId) throw new Error("Select a project first.");

      const chat = await api.post<Chat>("/chats", { projectId: selectedProjectId, title });
      const branch = await api.post<Branch>("/branches", { chatId: chat.id, title: "main" });
      return { chat, branch };
    },
    onSuccess: ({ chat, branch }) => {
      setSelectedChat(chat.id);
      setSelectedBranch(branch.id);
      qc.invalidateQueries({ queryKey: ["chats", selectedProjectId] });
    },
  });
}

export function useDeleteChat() {
  const qc = useQueryClient();
  const { selectedProjectId, selectedChatId, setSelectedChat, setSelectedBranch } = useAppStore();

  return useMutation({
    mutationFn: (chatId: string) => api.delete(`/chats/${chatId}`),
    onSuccess: (_data, chatId) => {
      if (selectedChatId === chatId) {
        setSelectedChat(null);
        setSelectedBranch(null);
      }
      qc.invalidateQueries({ queryKey: ["chats", selectedProjectId] });
    },
  });
}

// ── Branch CRUD ───────────────────────────────────────────────────────────────

export function useCreateBranch() {
  const qc = useQueryClient();
  const { selectedChatId, setSelectedBranch } = useAppStore();

  return useMutation({
    mutationFn: async (title: string) => {
      if (!selectedChatId) throw new Error("Select a chat first.");
      return api.post<Branch>("/branches", { chatId: selectedChatId, title });
    },
    onSuccess: (branch) => {
      setSelectedBranch(branch.id);
      qc.invalidateQueries({ queryKey: ["branches", selectedChatId] });
    },
  });
}

export function useDeleteBranch() {
  const qc = useQueryClient();
  const { selectedChatId, selectedBranchId, setSelectedBranch } = useAppStore();

  return useMutation({
    mutationFn: (branchId: string) => api.delete(`/branches/${branchId}`),
    onSuccess: (_data, branchId) => {
      if (selectedBranchId === branchId) setSelectedBranch(null);
      qc.invalidateQueries({ queryKey: ["branches", selectedChatId] });
    },
  });
}

export function useRenameBranch() {
  const qc = useQueryClient();
  const { selectedChatId } = useAppStore();

  return useMutation({
    mutationFn: ({ branchId, title }: { branchId: string; title: string }) =>
      api.patch<Branch>(`/branches/${branchId}`, { title }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["branches", selectedChatId] });
    },
  });
}

// ── Message delete ────────────────────────────────────────────────────────────

export function useDeleteMessage() {
  const qc = useQueryClient();
  const { selectedBranchId } = useAppStore();

  return useMutation({
    mutationFn: (messageId: string) => api.delete<Message>(`/messages/${messageId}`),
    onSuccess: () => {
      if (selectedBranchId) invalidateBranch(qc, selectedBranchId);
    },
  });
}

// ── Task actions ──────────────────────────────────────────────────────────────

export function useUpdateTaskStage() {
  const qc = useQueryClient();
  const { selectedBranchId } = useAppStore();

  return useMutation({
    mutationFn: ({ taskId, stage }: { taskId: string; stage: string }) =>
      api.patch<Task>(`/tasks/${taskId}`, { stage }),
    onSuccess: () => {
      if (selectedBranchId) invalidateBranch(qc, selectedBranchId);
    },
  });
}

export function usePauseTask() {
  const qc = useQueryClient();
  const { selectedBranchId } = useAppStore();

  return useMutation({
    mutationFn: (taskId: string) => api.post(`/tasks/${taskId}/pause`, {}),
    onSuccess: () => {
      if (selectedBranchId) invalidateBranch(qc, selectedBranchId);
    },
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
        await api.post<Run>("/runs", {
          projectId: selectedProjectId,
          chatId: selectedChatId,
          branchId: selectedBranchId,
        });
        setComposerState("running", "Агент продолжает выполнение после паузы...");
      }
    },
    onSettled: () => {
      if (selectedBranchId) invalidateBranch(qc, selectedBranchId);
    },
    onError: () => setComposerState("idle"),
  });
}

// ── Workspace file ────────────────────────────────────────────────────────────

export function useDeleteWorkspaceFile() {
  const qc = useQueryClient();
  const { selectedProjectId } = useAppStore();

  return useMutation({
    mutationFn: (filePath: string) =>
      api.delete(`/projects/${selectedProjectId}/workspace/file?path=${encodeURIComponent(filePath)}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["workspace-tree", selectedProjectId] });
    },
  });
}

// ── Project creation ──────────────────────────────────────────────────────────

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
