import { Controller, Get, Param, Post } from '@nestjs/common';
import { McpService } from './mcp.service';

@Controller('projects/:projectId/mcp')
export class McpController {
  constructor(private readonly mcpService: McpService) {}

  @Get('servers')
  async listServers(@Param('projectId') projectId: string) {
    return await this.mcpService.listServers(projectId);
  }

  @Post('servers/:serverName/test')
  async testServer(
    @Param('projectId') projectId: string,
    @Param('serverName') serverName: string,
  ) {
    return await this.mcpService.testServer(projectId, serverName);
  }

  @Get('servers/:serverName/catalog')
  async getCatalog(
    @Param('projectId') projectId: string,
    @Param('serverName') serverName: string,
  ) {
    return await this.mcpService.getCatalog(projectId, serverName);
  }
}
