import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CreateBranchDto } from '../common/dto/create-branch.dto';
import { UpdateBranchDto } from '../common/dto/update-branch.dto';
import { BranchesService } from './branches.service';

@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Get()
  async list(@Query('chatId') chatId?: string) {
    return {
      items: await this.branchesService.list(chatId),
    };
  }

  @Post()
  async create(@Body() body: CreateBranchDto) {
    return await this.branchesService.create(body);
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    return await this.branchesService.getOrThrow(id);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: UpdateBranchDto) {
    return await this.branchesService.update(id, body);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return await this.branchesService.remove(id);
  }
}
