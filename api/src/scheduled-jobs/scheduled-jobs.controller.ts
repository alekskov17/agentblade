import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CreateScheduledJobInput, ScheduledJobsService, UpdateScheduledJobInput } from './scheduled-jobs.service';

@Controller('scheduled-jobs')
export class ScheduledJobsController {
  constructor(private readonly scheduledJobsService: ScheduledJobsService) {}

  @Get('due')
  async listDue() {
    return { items: await this.scheduledJobsService.listDue() };
  }

  @Get()
  async list(@Query('projectId') projectId: string) {
    return { items: await this.scheduledJobsService.list(projectId) };
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    return await this.scheduledJobsService.getOrThrow(id);
  }

  @Post()
  async create(@Body() body: CreateScheduledJobInput) {
    return await this.scheduledJobsService.create(body);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: UpdateScheduledJobInput) {
    return await this.scheduledJobsService.update(id, body);
  }

  @Patch(':id/fired')
  async markFired(@Param('id') id: string, @Body() body: { lastRunId: string }) {
    return await this.scheduledJobsService.markFired(id, body.lastRunId);
  }

  @Patch(':id/failed')
  async markFailed(@Param('id') id: string, @Body() body: { errorText: string }) {
    return await this.scheduledJobsService.markFailed(id, body.errorText);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return await this.scheduledJobsService.remove(id);
  }
}
