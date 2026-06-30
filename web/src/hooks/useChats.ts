import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Chat } from "@/types";

export function useChats(projectId: string | null) {
  return useQuery({
    queryKey: ["chats", projectId],
    queryFn: () =>
      api.get<{ items: Chat[] }>(`/chats?projectId=${projectId}`).then((r) => r.items),
    enabled: !!projectId,
    staleTime: 15_000,
  });
}
