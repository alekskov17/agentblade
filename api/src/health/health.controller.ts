import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/public.decorator';

@Public()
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
      dependencies: {
        databaseConfigured: Boolean(process.env.DATABASE_URL),
        redisConfigured: Boolean(process.env.REDIS_URL),
        sandboxConfigured: Boolean(process.env.SANDBOX_BASE_URL),
      },
    };
  }
}
