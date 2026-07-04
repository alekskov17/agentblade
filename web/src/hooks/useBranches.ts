import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useAppStore } from "@/store";
import type { Branch } from "@/types";

export function useBranches(chatId: string | null) {
  return useQuery({
    queryKey: ["branches", chatId],
    queryFn: () =>
      api.get<{ items: Branch[] }>(`/branches?chatId=${chatId}`).then((r) => r.items),
    enabled: !!chatId,
    staleTime: 15_000,
  });
}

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
