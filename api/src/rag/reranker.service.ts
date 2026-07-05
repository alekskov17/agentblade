import { Injectable } from '@nestjs/common';

export type RerankerCandidate = {
  id: string;
  path: string;
  content: string;
  language: string;
  symbolName: string | null;
  startLine: number;
  endLine: number;
  distance: number;
  heuristicScore?: number;
};

export type RerankerConfig = {
  enabled: boolean;
  provider: string;
  model: string;
  apiKey: string;
  baseUrl: string;
  topN: number;
  minScore: number;
  timeoutMs: number;
};

export type RerankerResultItem = RerankerCandidate & {
  rerankerScore?: number;
  rerankerReason?: string;
};

export type RerankerResult = {
  applied: boolean;
  provider: string;
  model: string;
  fallbackReason?: string;
  items: RerankerResultItem[];
};

type ChatCompletionsResponse = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
};

@Injectable()
export class RerankerService {
  async rerank(
    query: string,
    candidates: RerankerCandidate[],
    config: RerankerConfig,
  ): Promise<RerankerResult> {
    const limited = candidates.slice(0, Math.max(1, Math.min(config.topN, 100)));
    if (!config.enabled || limited.length === 0) {
      return {
        applied: false,
        provider: config.provider,
        model: config.model,
        fallbackReason: 'Reranker is disabled.',
        items: this.buildFallbackItems(limited),
      };
    }

    if (!this.isSupportedProvider(config.provider)) {
      return {
        applied: false,
        provider: config.provider,
        model: config.model,
        fallbackReason: `Unsupported reranker provider: ${config.provider || 'unknown'}.`,
        items: this.buildFallbackItems(limited),
      };
    }

    if (!config.apiKey || !config.model || !config.baseUrl) {
      return {
        applied: false,
        provider: config.provider,
        model: config.model,
        fallbackReason: 'Reranker credentials or model are not configured.',
        items: this.buildFallbackItems(limited),
      };
    }

    try {
      const response = await fetch(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content:
                'You are a document reranker. Rank candidates by relevance to the query. '
                + 'Return only strict JSON: {"results":[{"index":number,"score":number,"reason":string}]}. '
                + 'Score must be between 0 and 1. Penalize lexical lookalikes and misleading near-matches.',
            },
            {
              role: 'user',
              content: this.buildPrompt(query, limited),
            },
          ],
        }),
        signal: AbortSignal.timeout(Math.max(1000, config.timeoutMs)),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        return {
          applied: false,
          provider: config.provider,
          model: config.model,
          fallbackReason: `Reranker request failed with ${response.status}: ${body.slice(0, 300)}`,
          items: this.buildFallbackItems(limited),
        };
      }

      const payload = (await response.json()) as ChatCompletionsResponse;
      const content = this.extractResponseText(payload);
      const ranked = this.parseAndMerge(content, limited);

      if (ranked.length === 0) {
        return {
          applied: false,
          provider: config.provider,
          model: config.model,
          fallbackReason: 'Reranker returned no parseable scores.',
          items: this.buildFallbackItems(limited),
        };
      }

      return {
        applied: true,
        provider: config.provider,
        model: config.model,
        items: ranked,
      };
    } catch (error) {
      return {
        applied: false,
        provider: config.provider,
        model: config.model,
        fallbackReason: String(error instanceof Error ? error.message : error || 'Reranker failed.'),
        items: this.buildFallbackItems(limited),
      };
    }
  }

  private isSupportedProvider(provider: string) {
    return ['openai', 'openrouter', 'custom'].includes(String(provider || '').trim().toLowerCase());
  }

  private buildPrompt(query: string, candidates: RerankerCandidate[]) {
    const parts = candidates.map((item, index) => [
      `Index: ${index}`,
      `Path: ${item.path}`,
      `Lines: ${item.startLine}-${item.endLine}`,
      `VectorDistance: ${Number(item.distance).toFixed(4)}`,
      `HeuristicScore: ${Number(item.heuristicScore ?? 0).toFixed(4)}`,
      'Content:',
      this.truncate(item.content, 1400),
    ].join('\n'));

    return [
      `Query: ${query}`,
      '',
      'Candidates:',
      parts.join('\n\n---\n\n'),
    ].join('\n');
  }

  private extractResponseText(payload: ChatCompletionsResponse) {
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content === 'string') {
      return content;
    }
    if (Array.isArray(content)) {
      return content.map((item) => item?.text || '').join('\n');
    }
    return '';
  }

  private parseAndMerge(content: string, candidates: RerankerCandidate[]): RerankerResultItem[] {
    const parsed = this.parseJsonBlock(content);
    const rawResults = Array.isArray(parsed?.results) ? parsed.results : [];
    const scored = rawResults
      .map((entry) => ({
        index: Number((entry as Record<string, unknown>).index),
        score: Number((entry as Record<string, unknown>).score),
        reason: String((entry as Record<string, unknown>).reason || '').trim(),
      }))
      .filter((entry) =>
        Number.isInteger(entry.index)
        && entry.index >= 0
        && entry.index < candidates.length
        && Number.isFinite(entry.score),
      );

    if (scored.length === 0) {
      return [];
    }

    const byIndex = new Map<number, { score: number; reason: string }>();
    for (const entry of scored) {
      const normalizedScore = Math.min(Math.max(entry.score, 0), 1);
      byIndex.set(entry.index, { score: normalizedScore, reason: entry.reason.slice(0, 280) });
    }

    return candidates
      .map((candidate, index) => {
        const scoredEntry = byIndex.get(index);
        return {
          ...candidate,
          rerankerScore: scoredEntry?.score,
          rerankerReason: scoredEntry?.reason || undefined,
        };
      })
      .sort((a, b) =>
        Number(b.rerankerScore ?? -1) - Number(a.rerankerScore ?? -1)
        || Number(b.heuristicScore ?? 0) - Number(a.heuristicScore ?? 0)
        || a.distance - b.distance
        || a.path.localeCompare(b.path),
      );
  }

  private buildFallbackItems(candidates: RerankerCandidate[]): RerankerResultItem[] {
    return [...candidates].sort((a, b) =>
      Number(b.heuristicScore ?? 0) - Number(a.heuristicScore ?? 0)
      || a.distance - b.distance
      || a.path.localeCompare(b.path),
    );
  }

  private parseJsonBlock(content: string): Record<string, unknown> | null {
    const source = String(content || '').trim();
    if (!source) {
      return null;
    }

    try {
      return JSON.parse(source) as Record<string, unknown>;
    } catch {}

    const start = source.indexOf('{');
    const end = source.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(source.slice(start, end + 1)) as Record<string, unknown>;
      } catch {}
    }

    return null;
  }

  private truncate(value: string, maxLength: number) {
    return String(value || '').slice(0, maxLength);
  }
}
