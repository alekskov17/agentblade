import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly redis = new Redis(
    process.env.REDIS_URL || 'redis://redis:6379',
  );
  private readonly runQueueName =
    process.env.RUN_QUEUE_NAME || 'agent:runs:queue';
  private readonly ragQueueName =
    process.env.RAG_QUEUE_NAME || 'agent:rag:queue';

  async enqueueRun(runId: string) {
    await this.redis.lpush(
      this.runQueueName,
      JSON.stringify({
        type: 'run.process',
        runId,
        createdAt: new Date().toISOString(),
      }),
    );
  }

  async enqueueRagIndexJob(sourceId: string) {
    await this.redis.lpush(
      this.ragQueueName,
      JSON.stringify({
        type: 'rag.index',
        sourceId,
        createdAt: new Date().toISOString(),
      }),
    );
  }

  async setRunActivity(runId: string, message: string): Promise<void> {
    await this.redis.set(
      `run:${runId}:activity`,
      JSON.stringify({ message, ts: Date.now() }),
      'EX',
      300,
    );
  }

  async getRunActivity(runId: string): Promise<{ message: string; ts: number } | null> {
    const raw = await this.redis.get(`run:${runId}:activity`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as { message: string; ts: number };
    } catch {
      return null;
    }
  }

  async clearRunActivity(runId: string): Promise<void> {
    await this.redis.del(`run:${runId}:activity`);
  }

  async onModuleDestroy() {
    await this.redis.quit();
  }
}
