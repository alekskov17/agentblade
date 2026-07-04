import { Injectable } from '@nestjs/common';
import { ChunkingStrategy, RawChunk } from './chunking-strategy.interface';
import { LineChunkingStrategy } from './line-chunking.strategy';
import { MarkdownChunkingStrategy } from './markdown-chunking.strategy';

const LANGUAGE_BY_EXT: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.json': 'json',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.md': 'markdown',
  '.mdx': 'markdown',
  '.css': 'css',
  '.html': 'html',
  '.sql': 'sql',
  '.py': 'python',
  '.go': 'go',
  '.php': 'php',
  '.prisma': 'prisma',
};

@Injectable()
export class ChunkerService {
  private readonly markdownStrategy = new MarkdownChunkingStrategy();
  private readonly genericStrategy = new LineChunkingStrategy();

  detectLanguage(filePath: string): string {
    const ext = this.extOf(filePath);
    return LANGUAGE_BY_EXT[ext] || 'text';
  }

  chunkFile(filePath: string, content: string): RawChunk[] {
    return this.strategyFor(filePath).chunk(content);
  }

  private strategyFor(filePath: string): ChunkingStrategy {
    const ext = this.extOf(filePath);
    if (ext === '.md' || ext === '.mdx') {
      return this.markdownStrategy;
    }
    return this.genericStrategy;
  }

  private extOf(filePath: string): string {
    const dot = filePath.lastIndexOf('.');
    return dot === -1 ? '' : filePath.slice(dot).toLowerCase();
  }
}
