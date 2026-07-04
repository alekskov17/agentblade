import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useAppStore } from "@/store";
import type { Chat, Branch } from "@/types";

export function useChats(projectId: string | null) {
  return useQuery({
    queryKey: ["chats", projectId],
    queryFn: () =>
      api.get<{ items: Chat[] }>(`/chats?projectId=${projectId}`).then((r) => r.items),
    enabled: !!projectId,
    staleTime: 15_000,
  });
}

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
      if (selectedChatId === chatId) { setSelectedChat(null); setSelectedBranch(null); }
      qc.invalidateQueries({ queryKey: ["chats", selectedProjectId] });
    },
  });
}
