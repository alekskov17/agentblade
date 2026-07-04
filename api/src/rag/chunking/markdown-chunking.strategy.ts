import { Injectable } from '@nestjs/common';
import { ChunkingStrategy, RawChunk } from './chunking-strategy.interface';

const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const MAX_CHARS = 1500;
const CHAR_OVERLAP = 150;

/** Splits markdown by headings; each section runs until the next heading of equal-or-higher level. */
@Injectable()
export class MarkdownChunkingStrategy implements ChunkingStrategy {
  chunk(content: string): RawChunk[] {
    const lines = content.split('\n');
    const chunks: RawChunk[] = [];

    let sectionStart = 0;
    let sectionTitle: string | null = null;
    let sectionLevel = 0;

    const flush = (endLineExclusive: number) => {
      const text = lines.slice(sectionStart, endLineExclusive).join('\n').trim();
      if (text.length > 0) {
        for (const piece of this.splitByChars(text)) {
          chunks.push({
            type: 'markdown_section',
            symbolName: sectionTitle,
            startLine: sectionStart + 1,
            endLine: endLineExclusive,
            content: piece,
          });
        }
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const match = lines[i].match(HEADING_RE);
      if (!match) {
        continue;
      }
      const level = match[1].length;
      if (i > sectionStart && level <= (sectionLevel || level)) {
        flush(i);
        sectionStart = i;
      }
      sectionTitle = match[2].trim();
      sectionLevel = level;
    }
    flush(lines.length);

    if (chunks.length === 0 && content.trim().length > 0) {
      chunks.push({
        type: 'markdown_section',
        symbolName: null,
        startLine: 1,
        endLine: lines.length,
        content: content.trim(),
      });
    }

    return chunks;
  }

  private splitByChars(text: string): string[] {
    if (text.length <= MAX_CHARS) {
      return [text];
    }
    const pieces: string[] = [];
    const step = MAX_CHARS - CHAR_OVERLAP;
    for (let i = 0; i < text.length; i += step) {
      pieces.push(text.slice(i, i + MAX_CHARS));
      if (i + MAX_CHARS >= text.length) break;
    }
    return pieces;
  }
}
