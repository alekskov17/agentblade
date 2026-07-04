import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { EmbeddingProvider } from './embedding-provider.interface';

/**
 * Deterministic hash-based embedding for tests and local dev without Ollama.
 * Not semantically meaningful — only useful to exercise the storage/search
 * pipeline without a real model.
 */
@Injectable()
export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'mock';
  readonly dim = 768;

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.hashToVector(text));
  }

  private hashToVector(text: string): number[] {
    const vector = new Array(this.dim).fill(0);
    let seedBuffer = createHash('sha256').update(text).digest();
    for (let i = 0; i < this.dim; i++) {
      if (i > 0 && i % seedBuffer.length === 0) {
        seedBuffer = createHash('sha256').update(seedBuffer).digest();
      }
      vector[i] = (seedBuffer[i % seedBuffer.length] / 255) * 2 - 1;
    }
    return vector;
  }
}
