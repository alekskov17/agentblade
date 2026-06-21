import { Controller, Get } from '@nestjs/common';

@Controller()
export class HealthController {
  @Get()
  root() {
    return {
      service: 'agent-api',
      status: 'ok',
      framework: 'nestjs',
      next: [
        'Add persistence layer',
        'Add auth module',
        'Add websocket gateway',
        'Connect worker and sandbox contracts',
      ],
    };
  }

  @Get('health')
  health() {
    return {
      ok: true,
      service: 'api',
      databaseUrl: process.env.DATABASE_URL || null,
      redisUrl: process.env.REDIS_URL || null,
      sandboxBaseUrl: process.env.SANDBOX_BASE_URL || null,
    };
  }
}
