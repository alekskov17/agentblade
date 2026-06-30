import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Message } from "@/types";

export function useMessages(branchId: string | null) {
  return useQuery({
    queryKey: ["messages", branchId],
    queryFn: () =>
      api.get<{ items: Message[] }>(`/messages?branchId=${branchId}`).then((r) => r.items),
    enabled: !!branchId,
    staleTime: 5_000,
  });
}
