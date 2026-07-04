import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { AssignProjectTaskWorkflowDto } from '../common/dto/assign-project-task-workflow.dto';
import { CreateTaskWorkflowDefinitionDto } from '../common/dto/create-task-workflow-definition.dto';
import { CreateTaskWorkflowExecutionDto } from '../common/dto/create-task-workflow-execution.dto';
import { CreateTaskWorkflowNodeExecutionDto } from '../common/dto/create-task-workflow-node-execution.dto';
import { GenerateTaskWorkflowDto } from '../common/dto/generate-task-workflow.dto';
import { SubmitTaskWorkflowUserInputDto } from '../common/dto/submit-task-workflow-user-input.dto';
import { ValidateGeneratedWorkflowDto } from '../common/dto/validate-generated-workflow.dto';
import { UpdateTaskWorkflowDefinitionDto } from '../common/dto/update-task-workflow-definition.dto';
import { UpdateTaskWorkflowExecutionDto } from '../common/dto/update-task-workflow-execution.dto';
import { UpdateTaskWorkflowNodeExecutionDto } from '../common/dto/update-task-workflow-node-execution.dto';
import { TaskWorkflowsService } from './task-workflows.service';

@Controller('task-workflows')
export class TaskWorkflowsController {
  constructor(private readonly taskWorkflowsService: TaskWorkflowsService) {}

  @Get()
  async list(@Query('projectId') projectId?: string) {
    return {
      items: await this.taskWorkflowsService.list(projectId),
    };
  }

  @Post()
  async create(@Body() body: CreateTaskWorkflowDefinitionDto) {
    return await this.taskWorkflowsService.create(body);
  }

  @Post('generate')
  async generate(@Body() body: GenerateTaskWorkflowDto) {
    return await this.taskWorkflowsService.generateDynamicWorkflow(body);
  }

  @Post('validate')
  async validate(@Body() body: ValidateGeneratedWorkflowDto) {
    return await this.taskWorkflowsService.validateGeneratedWorkflow(
      body.graphJson,
      body.topLevelStateMapJson,
    );
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    return await this.taskWorkflowsService.getOrThrow(id);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: UpdateTaskWorkflowDefinitionDto) {
    return await this.taskWorkflowsService.update(id, body);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return await this.taskWorkflowsService.remove(id);
  }

  @Post(':id/publish')
  async publish(@Param('id') id: string) {
    return await this.taskWorkflowsService.publish(id);
  }

  @Post(':id/assign')
  async assignToProject(@Param('id') id: string, @Body() body: AssignProjectTaskWorkflowDto) {
    return await this.taskWorkflowsService.assignToProject(id, body.projectId);
  }

  @Get(':id/executions')
  async listExecutions(@Param('id') id: string) {
    return {
      items: await this.taskWorkflowsService.listExecutions(id),
    };
  }

  @Post(':id/executions')
  async createExecution(@Param('id') id: string, @Body() body: CreateTaskWorkflowExecutionDto) {
    return await this.taskWorkflowsService.createExecution(id, body);
  }

  @Patch('executions/:id')
  async updateExecution(@Param('id') id: string, @Body() body: UpdateTaskWorkflowExecutionDto) {
    return await this.taskWorkflowsService.updateExecution(id, body);
  }

  @Post('executions/:id/nodes')
  async createNodeExecution(
    @Param('id') id: string,
    @Body() body: CreateTaskWorkflowNodeExecutionDto,
  ) {
    return await this.taskWorkflowsService.createNodeExecution(id, body);
  }

  @Patch('node-executions/:id')
  async updateNodeExecution(
    @Param('id') id: string,
    @Body() body: UpdateTaskWorkflowNodeExecutionDto,
  ) {
    return await this.taskWorkflowsService.updateNodeExecution(id, body);
  }

  @Post('executions/:id/submit-input')
  async submitExecutionInput(
    @Param('id') id: string,
    @Body() body: SubmitTaskWorkflowUserInputDto,
  ) {
    return await this.taskWorkflowsService.submitUserInput(id, body);
  }
}
