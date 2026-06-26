import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { McpAdapterRuntimeController } from './mcp-adapter-runtime.controller';
import { McpAdapterRuntimeService } from './mcp-adapter-runtime.service';
import { McpAdaptersController } from './mcp-adapters.controller';
import { McpAdaptersService } from './mcp-adapters.service';

@Module({
  imports: [PrismaModule],
  controllers: [McpAdaptersController, McpAdapterRuntimeController],
  providers: [McpAdaptersService, McpAdapterRuntimeService],
  exports: [McpAdaptersService, McpAdapterRuntimeService],
})
export class McpAdaptersModule {}
