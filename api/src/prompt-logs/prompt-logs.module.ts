import { Module } from '@nestjs/common';
import { PromptLogsController } from './prompt-logs.controller';
import { PromptLogsService } from './prompt-logs.service';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [PromptLogsController],
  providers: [PromptLogsService],
  exports: [PromptLogsService],
})
export class PromptLogsModule {}
