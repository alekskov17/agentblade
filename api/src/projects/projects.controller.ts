import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CreateProjectDto } from '../common/dto/create-project.dto';
import { UpdateProjectMemoryDto } from '../common/dto/update-project-memory.dto';
import { UpdateProjectSettingsDto } from '../common/dto/update-project-settings.dto';
import { ProjectsService } from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  async list() {
    return {
      items: await this.projectsService.list(),
    };
  }

  @Post()
  async create(@Body() body: CreateProjectDto) {
    return await this.projectsService.create(body);
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    return await this.projectsService.getOrThrow(id);
  }

  @Get(':id/workspace/tree')
  async getWorkspaceTree(@Param('id') id: string): Promise<unknown> {
    return await this.projectsService.getWorkspaceTree(id);
  }

  @Delete(':id/workspace/file')
  async deleteWorkspaceFile(
    @Param('id') id: string,
    @Query('path') filePath: string,
  ): Promise<unknown> {
    return await this.projectsService.deleteWorkspaceFile(id, filePath);
  }

  @Get(':id/workspace/file')
  async getWorkspaceFile(
    @Param('id') id: string,
    @Query('path') filePath: string,
  ): Promise<unknown> {
    return await this.projectsService.getWorkspaceFile(id, filePath);
  }

  @Post(':id/workspace/file')
  async uploadWorkspaceFile(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ): Promise<unknown> {
    return await this.projectsService.uploadWorkspaceFile(id, body);
  }

  @Patch(':id/settings')
  async updateSettings(
    @Param('id') id: string,
    @Body() body: UpdateProjectSettingsDto,
  ) {
    return await this.projectsService.updateProjectSettings(id, body);
  }

  @Patch(':id/memory')
  async updateMemory(
    @Param('id') id: string,
    @Body() body: UpdateProjectMemoryDto,
  ) {
    return await this.projectsService.updateProjectMemory(id, body);
  }

  @Post(':id/mcp-servers')
  async createMcpServer(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return await this.projectsService.upsertMcpServer(id, null, body);
  }

  @Patch(':id/mcp-servers/:serverName')
  async updateMcpServer(
    @Param('id') id: string,
    @Param('serverName') serverName: string,
    @Body() body: Record<string, unknown>,
  ) {
    return await this.projectsService.upsertMcpServer(id, serverName, body);
  }

  @Delete(':id/mcp-servers/:serverName')
  async deleteMcpServer(@Param('id') id: string, @Param('serverName') serverName: string) {
    return await this.projectsService.deleteMcpServer(id, serverName);
  }

  @Post(':id/mcp-servers/:serverName/toggle')
  async toggleMcpServer(@Param('id') id: string, @Param('serverName') serverName: string) {
    return await this.projectsService.toggleMcpServer(id, serverName);
  }

}
