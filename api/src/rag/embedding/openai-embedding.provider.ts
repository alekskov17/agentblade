import { Injectable } from '@nestjs/common';
import { EmbeddingProvider } from './embedding-provider.interface';

type OpenAiEmbeddingResponse = {
  data: Array<{
    embedding: number[];
  }>;
};

@Injectable()
export class OpenAiEmbeddingProvider implements EmbeddingProvider {
  private readonly apiKey = process.env.OPENAI_API_KEY || '';
  private readonly baseUrl =
    process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  private readonly model =
    process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small';
  readonly dim = Number(process.env.OPENAI_EMBEDDING_DIMENSIONS || 768);

  get name(): string {
    return `openai:${this.model}`;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (!this.apiKey) {
      throw new Error('OPENAI_API_KEY is required when RAG_EMBEDDING_PROVIDER=openai');
    }

    if (texts.length === 0) {
      return [];
    }

    const response = await fetch(`${this.baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        input: texts,
        dimensions: this.dim,
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(
        `openai embeddings failed with ${response.status}: ${body.slice(0, 500)}`,
      );
    }

    const data = (await response.json()) as OpenAiEmbeddingResponse;
    return data.data.map((item) => item.embedding);
  }
}
