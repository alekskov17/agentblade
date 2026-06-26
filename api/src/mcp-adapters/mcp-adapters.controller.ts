import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { CreateMcpAdapterDto } from '../common/dto/create-mcp-adapter.dto';
import { UpdateMcpAdapterDto } from '../common/dto/update-mcp-adapter.dto';
import { McpAdaptersService } from './mcp-adapters.service';

@Controller('mcp-adapters')
export class McpAdaptersController {
  constructor(private readonly mcpAdaptersService: McpAdaptersService) {}

  @Get()
  async list() {
    return {
      items: await this.mcpAdaptersService.list(),
    };
  }

  @Post()
  async create(@Body() body: CreateMcpAdapterDto) {
    return await this.mcpAdaptersService.create(body);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: UpdateMcpAdapterDto) {
    return await this.mcpAdaptersService.update(id, body);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return await this.mcpAdaptersService.remove(id);
  }
}
