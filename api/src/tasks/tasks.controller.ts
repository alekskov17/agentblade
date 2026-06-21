import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CreateTaskStepDto } from '../common/dto/create-task-step.dto';
import { CreateTaskDto } from '../common/dto/create-task.dto';
import { UpdateTaskStepDto } from '../common/dto/update-task-step.dto';
import { UpdateTaskDto } from '../common/dto/update-task.dto';
import { TasksService } from './tasks.service';

@Controller()
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get('tasks')
  async list(@Query('branchId') branchId?: string) {
    return {
      items: await this.tasksService.list(branchId),
    };
  }

  @Get('tasks/:id')
  async get(@Param('id') id: string) {
    return await this.tasksService.getOrThrow(id);
  }

  @Post('tasks')
  async create(@Body() body: CreateTaskDto) {
    return await this.tasksService.create(body);
  }

  @Patch('tasks/:id')
  async update(@Param('id') id: string, @Body() body: UpdateTaskDto) {
    return await this.tasksService.update(id, body);
  }

  @Post('tasks/:id/pause')
  async pause(@Param('id') id: string) {
    return await this.tasksService.pause(id);
  }

  @Post('tasks/:id/resume')
  async resume(@Param('id') id: string) {
    return await this.tasksService.resume(id);
  }

  @Post('tasks/:id/steps')
  async createStep(@Param('id') id: string, @Body() body: Omit<CreateTaskStepDto, 'taskId'>) {
    return await this.tasksService.createStep({
      ...body,
      taskId: id,
    });
  }

  @Patch('task-steps/:id')
  async updateStep(@Param('id') id: string, @Body() body: UpdateTaskStepDto) {
    return await this.tasksService.updateStep(id, body);
  }
}
