import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SummaryMcpController } from './summary-mcp.controller';
import { SummaryMcpService } from './summary-mcp.service';

@Module({
  imports: [PrismaModule],
  controllers: [SummaryMcpController],
  providers: [SummaryMcpService],
})
export class SummaryModule {}
