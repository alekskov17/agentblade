import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ScheduledJobsMcpController } from './scheduled-jobs-mcp.controller';
import { ScheduledJobsMcpService } from './scheduled-jobs-mcp.service';
import { ScheduledJobsController } from './scheduled-jobs.controller';
import { ScheduledJobsService } from './scheduled-jobs.service';

@Module({
  imports: [PrismaModule],
  controllers: [ScheduledJobsController, ScheduledJobsMcpController],
  providers: [ScheduledJobsService, ScheduledJobsMcpService],
  exports: [ScheduledJobsService],
})
export class ScheduledJobsModule {}
