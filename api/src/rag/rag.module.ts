import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { QueueModule } from '../queue/queue.module';
import { RagController } from './rag.controller';
import { RagMcpController } from './rag-mcp.controller';
import { RagMcpService } from './rag-mcp.service';
import { RagService } from './rag.service';
import { ChunkerService } from './chunking/chunker.service';
import { EMBEDDING_PROVIDER } from './embedding/embedding-provider.interface';
import { OllamaEmbeddingProvider } from './embedding/ollama-embedding.provider';
import { MockEmbeddingProvider } from './embedding/mock-embedding.provider';
import { OpenAiEmbeddingProvider } from './embedding/openai-embedding.provider';
import { ExternalRagApiKeyGuard } from './external-rag-api-key.guard';
import { RerankerService } from './reranker.service';

@Module({
  imports: [PrismaModule, QueueModule],
  controllers: [RagController, RagMcpController],
  providers: [
    RagService,
    RagMcpService,
    ChunkerService,
    RerankerService,
    ExternalRagApiKeyGuard,
    {
      provide: EMBEDDING_PROVIDER,
      useFactory: () => {
        switch (process.env.RAG_EMBEDDING_PROVIDER) {
          case 'mock':
            return new MockEmbeddingProvider();
          case 'openai':
            return new OpenAiEmbeddingProvider();
          case 'ollama':
          default:
            return new OllamaEmbeddingProvider();
        }
      },
    },
  ],
  exports: [RagService, ChunkerService, RerankerService],
})
export class RagModule {}
