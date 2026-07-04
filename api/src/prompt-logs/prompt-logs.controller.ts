import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { PromptLogsService, CreatePromptLogDto } from './prompt-logs.service';

@Controller('prompt-logs')
export class PromptLogsController {
  constructor(private readonly service: PromptLogsService) {}

  @Post()
  async create(@Body() body: CreatePromptLogDto) {
    return this.service.create(body);
  }

  @Get()
  async list(
    @Query('projectId') projectId: string,
    @Query('step') step?: string,
    @Query('runId') runId?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.service.list(projectId, {
      step,
      runId,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    return this.service.get(id);
  }

  @Delete('cleanup')
  async cleanup(
    @Query('projectId') projectId: string,
    @Query('keepDays') keepDays?: string,
  ) {
    return this.service.deleteOld(projectId, keepDays ? Number(keepDays) : 7);
  }
}
