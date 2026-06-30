import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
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
