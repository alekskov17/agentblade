import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";

export type PromptLogSummary = {
  id: string;
  projectId: string;
  runId: string | null;
  branchId: string | null;
  chatId: string | null;
  step: string;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number | null;
  createdAt: string;
};

export type PromptLogDetail = PromptLogSummary & {
  systemPrompt: string | null;
  messagesJson: unknown[];
  response: string | null;
};

type ListResult = { items: PromptLogSummary[]; total: number; limit: number; offset: number };

export function usePromptLogs(projectId: string | null, opts: { step?: string; runId?: string; limit?: number; offset?: number } = {}) {
  return useQuery<ListResult>({
    queryKey: ["prompt-logs", projectId, opts],
    queryFn: () => {
      const params = new URLSearchParams({ projectId: projectId! });
      if (opts.step) params.set("step", opts.step);
      if (opts.runId) params.set("runId", opts.runId);
      if (opts.limit) params.set("limit", String(opts.limit));
      if (opts.offset) params.set("offset", String(opts.offset));
      return api.get<ListResult>(`/prompt-logs?${params}`);
    },
    enabled: Boolean(projectId),
    refetchInterval: 5000,
  });
}

export function usePromptLog(id: string | null) {
  return useQuery<PromptLogDetail>({
    queryKey: ["prompt-log", id],
    queryFn: () => api.get<PromptLogDetail>(`/prompt-logs/${id}`),
    enabled: Boolean(id),
  });
}
