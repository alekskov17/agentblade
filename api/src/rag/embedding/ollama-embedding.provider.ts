import { Injectable } from '@nestjs/common';
import { EmbeddingProvider } from './embedding-provider.interface';

@Injectable()
export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'ollama';
  readonly dim = 768; // nomic-embed-text default

  private readonly baseUrl =
    process.env.OLLAMA_BASE_URL || 'http://ollama:11434';
  private readonly model =
    process.env.OLLAMA_EMBEDDING_MODEL || 'nomic-embed-text';
  private readonly concurrency = Math.max(
    1,
    Number(process.env.RAG_EMBEDDING_CONCURRENCY || 4),
  );

  async embed(texts: string[]): Promise<number[][]> {
    const vectors: number[][] = new Array(texts.length);

    for (let start = 0; start < texts.length; start += this.concurrency) {
      const batch = texts.slice(start, start + this.concurrency);
      const batchVectors = await Promise.all(
        batch.map(async (text) => {
          const response = await fetch(`${this.baseUrl}/api/embeddings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: this.model, prompt: text, options: { num_ctx: 8192 } }),
          });
          if (!response.ok) {
            const body = await response.text().catch(() => '');
            throw new Error(
              `ollama embeddings failed with ${response.status}: ${body.slice(0, 300)}`,
            );
          }
          const data = (await response.json()) as { embedding: number[] };
          return data.embedding;
        }),
      );

      for (let i = 0; i < batchVectors.length; i++) {
        vectors[start + i] = batchVectors[i];
      }
    }

    return vectors;
  }
}
