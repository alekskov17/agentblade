import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly redis = new Redis(
    process.env.REDIS_URL || 'redis://redis:6379',
  );
  private readonly runQueueName =
    process.env.RUN_QUEUE_NAME || 'agent:runs:queue';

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

  async onModuleDestroy() {
    await this.redis.quit();
  }
}
