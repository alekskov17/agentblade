import { Injectable } from '@nestjs/common';
import { ChunkingStrategy, RawChunk } from './chunking-strategy.interface';

/**
 * Generic language-agnostic chunker: sliding window over lines with overlap.
 * Used for every file type that doesn't have a dedicated strategy. AST-aware
 * per-language chunking is intentionally deferred to a later phase — this
 * window approach is the cheapest thing that makes search useful.
 */
@Injectable()
export class LineChunkingStrategy implements ChunkingStrategy {
  constructor(
    private readonly windowSize = 60,
    private readonly overlap = 10,
    // Hard cap on chunk size in characters. Embedding models have a token
    // context limit (e.g. nomic-embed-text ~2048 tokens) — a line window can
    // still overflow it if lines are long (minified JS, prose without
    // newlines), so we additionally hard-split by character count.
    private readonly maxChars = 1500,
    // Character overlap between pieces produced by splitByChars, so context
    // is not lost at hard-split boundaries. ~150 chars ≈ 50–75 Latin tokens
    // or ~30–50 Cyrillic tokens, satisfying the "100–200 token overlap" goal.
    private readonly charOverlap = 150,
  ) {}

  chunk(content: string): RawChunk[] {
    const lines = content.split('\n');
    if (lines.length === 0) {
      return [];
    }

    const chunks: RawChunk[] = [];
    const step = Math.max(1, this.windowSize - this.overlap);

    for (let start = 0; start < lines.length; start += step) {
      const end = Math.min(start + this.windowSize, lines.length);
      const text = lines.slice(start, end).join('\n').trim();
      if (text.length > 0) {
        for (const piece of this.splitByChars(text)) {
          chunks.push({
            type: 'generic',
            symbolName: null,
            startLine: start + 1,
            endLine: end,
            content: piece,
          });
        }
      }
      if (end >= lines.length) {
        break;
      }
    }

    return chunks;
  }

  private splitByChars(text: string): string[] {
    if (text.length <= this.maxChars) {
      return [text];
    }
    const pieces: string[] = [];
    const step = this.maxChars - this.charOverlap;
    for (let i = 0; i < text.length; i += step) {
      pieces.push(text.slice(i, i + this.maxChars));
      if (i + this.maxChars >= text.length) break;
    }
    return pieces;
  }
}
