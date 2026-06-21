import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CreateRunDto } from '../common/dto/create-run.dto';
import { UpdateRunAuditDto } from '../common/dto/update-run-audit.dto';
import { UpdateRunStatusDto } from '../common/dto/update-run-status.dto';
import { RunsService } from './runs.service';

@Controller('runs')
export class RunsController {
  constructor(private readonly runsService: RunsService) {}

  @Get()
  async list(@Query('branchId') branchId?: string) {
    return {
      items: await this.runsService.list(branchId),
    };
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    return await this.runsService.getOrThrow(id);
  }

  @Post()
  async create(@Body() body: CreateRunDto) {
    return await this.runsService.create(body);
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() body: UpdateRunStatusDto,
  ) {
    return await this.runsService.updateStatus(id, body);
  }

  @Patch(':id/audit')
  async updateAudit(
    @Param('id') id: string,
    @Body() body: UpdateRunAuditDto,
  ) {
    return await this.runsService.updateAudit(id, body);
  }
}
