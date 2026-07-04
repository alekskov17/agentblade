export interface RawChunk {
  type: string;
  symbolName: string | null;
  startLine: number;
  endLine: number;
  content: string;
}

export interface ChunkingStrategy {
  chunk(content: string): RawChunk[];
}
