import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { UserProfile } from "@/types";

export function useUserProfiles() {
  return useQuery({
    queryKey: ["user-profiles"],
    queryFn: () => api.get<{ items: UserProfile[] }>("/user-profiles").then((r) => r.items),
    staleTime: 30_000,
  });
}

export function useSaveUserProfile(profileId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      profileId
        ? api.patch<UserProfile>(`/user-profiles/${profileId}`, data)
        : api.post<UserProfile>("/user-profiles", data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["user-profiles"] });
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}
