import { Injectable, NotFoundException } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ProjectsService } from '../projects/projects.service';
import { normalizeProjectMcpServers, ProjectMcpServerConfig } from './mcp-config';

type McpCatalog = {
  server: {
    name: string;
    transport: string;
    enabled: boolean;
    timeoutMs: number;
    target: string;
  };
  connection: {
    serverVersion: unknown;
    serverCapabilities: unknown;
    instructions: string | undefined;
  };
  tools: unknown[];
  resources: unknown[];
  prompts: unknown[];
};

@Injectable()
export class McpService {
  constructor(private readonly projectsService: ProjectsService) {}

  async listServers(projectId: string) {
    const project = await this.projectsService.getOrThrow(projectId);
    const preferences = (
      (project as { projectMemory?: { preferencesJson?: unknown } }).projectMemory?.preferencesJson ?? {}
    ) as Record<string, unknown>;
    const servers = normalizeProjectMcpServers(preferences.mcpServers);

    return {
      projectId,
      items: servers.map((server) => ({
        name: server.name,
        transport: server.transport,
        enabled: server.enabled,
        allowWriteTools: server.allowWriteTools,
        timeoutMs: server.timeoutMs,
        target: this.describeTarget(server),
      })),
    };
  }

  async testServer(projectId: string, serverName: string) {
    const server = await this.getServerOrThrow(projectId, serverName);

    return await this.withClient(server, async (client) => {
      await this.withTimeout(client.ping(), server.timeoutMs, 'MCP ping timed out');

      const [toolsResult, resourcesResult, promptsResult] = await Promise.all([
        this.withTimeout(client.listTools(), server.timeoutMs, 'MCP listTools timed out'),
        this.listResourcesSafe(client, server.timeoutMs),
        this.listPromptsSafe(client, server.timeoutMs),
      ]);

      return {
        ok: true,
        server: {
          name: server.name,
          transport: server.transport,
          allowWriteTools: server.allowWriteTools,
          target: this.describeTarget(server),
        },
        counts: {
          tools: Array.isArray(toolsResult.tools) ? toolsResult.tools.length : 0,
          resources: Array.isArray(resourcesResult.resources) ? resourcesResult.resources.length : 0,
          prompts: Array.isArray(promptsResult.prompts) ? promptsResult.prompts.length : 0,
        },
        connection: {
          serverVersion: client.getServerVersion(),
          serverCapabilities: client.getServerCapabilities(),
          instructions: client.getInstructions(),
        },
      };
    });
  }

  async getCatalog(projectId: string, serverName: string): Promise<McpCatalog> {
    const server = await this.getServerOrThrow(projectId, serverName);

    return await this.withClient(server, async (client) => {
      const [toolsResult, resourcesResult, promptsResult] = await Promise.all([
        this.withTimeout(client.listTools(), server.timeoutMs, 'MCP listTools timed out'),
        this.listResourcesSafe(client, server.timeoutMs),
        this.listPromptsSafe(client, server.timeoutMs),
      ]);

      return {
        server: {
          name: server.name,
          transport: server.transport,
          enabled: server.enabled,
          allowWriteTools: server.allowWriteTools,
          timeoutMs: server.timeoutMs,
          target: this.describeTarget(server),
        },
        connection: {
          serverVersion: client.getServerVersion(),
          serverCapabilities: client.getServerCapabilities(),
          instructions: client.getInstructions(),
        },
        tools: Array.isArray(toolsResult.tools) ? toolsResult.tools : [],
        resources: Array.isArray(resourcesResult.resources) ? resourcesResult.resources : [],
        prompts: Array.isArray(promptsResult.prompts) ? promptsResult.prompts : [],
      };
    });
  }

  private async getServerOrThrow(projectId: string, serverName: string) {
    const project = await this.projectsService.getOrThrow(projectId);
    const preferences = (
      (project as { projectMemory?: { preferencesJson?: unknown } }).projectMemory?.preferencesJson ?? {}
    ) as Record<string, unknown>;
    const servers = normalizeProjectMcpServers(preferences.mcpServers);
    const server = servers.find((item) => item.name === serverName);

    if (!server) {
      throw new NotFoundException(`MCP server ${serverName} not found in project settings`);
    }

    if (!server.enabled) {
      throw new NotFoundException(`MCP server ${serverName} is disabled`);
    }

    return server;
  }

  private async withClient<T>(
    server: ProjectMcpServerConfig,
    action: (client: Client) => Promise<T>,
  ): Promise<T> {
    const transport = this.createTransport(server);
    const client = new Client({
      name: 'agent-api',
      version: '0.1.0',
    });

    try {
      await this.withTimeout(client.connect(transport), server.timeoutMs, 'MCP connect timed out');
      return await action(client);
    } finally {
      await transport.close().catch(() => undefined);
    }
  }

  private createTransport(server: ProjectMcpServerConfig) {
    if (server.transport === 'stdio') {
      const command = this.resolveStdioCommand(server);
      return new StdioClientTransport({
        command,
        ...(server.args ? { args: server.args } : {}),
        ...(server.cwd ? { cwd: server.cwd } : {}),
        ...(server.env ? { env: server.env } : {}),
        stderr: 'pipe',
      });
    }

    if (server.transport === 'sse') {
      return new SSEClientTransport(new URL(server.url!), {
        requestInit: server.headers ? { headers: server.headers } : undefined,
      });
    }

    return new StreamableHTTPClientTransport(new URL(server.url!), {
      requestInit: server.headers ? { headers: server.headers } : undefined,
    });
  }

  private resolveStdioCommand(server: ProjectMcpServerConfig) {
    const configuredCommand = server.command!;
    if (!server.name.toLowerCase().includes('filesystem') || existsSync(configuredCommand)) {
      return configuredCommand;
    }

    const bundledCommand = resolve(process.cwd(), 'node_modules/.bin/mcp-server-filesystem');
    return existsSync(bundledCommand) ? bundledCommand : configuredCommand;
  }

  private describeTarget(server: ProjectMcpServerConfig) {
    if (server.transport === 'stdio') {
      return [server.command, ...(server.args ?? [])].filter(Boolean).join(' ');
    }

    return server.url || '';
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, errorText: string): Promise<T> {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        setTimeout(() => reject(new Error(errorText)), timeoutMs);
      }),
    ]);
  }

  private async listResourcesSafe(client: Client, timeoutMs: number) {
    try {
      return await this.withTimeout(client.listResources(), timeoutMs, 'MCP listResources timed out');
    } catch (error) {
      if (this.isMethodNotFoundError(error)) {
        return { resources: [] as unknown[] };
      }
      throw error;
    }
  }

  private async listPromptsSafe(client: Client, timeoutMs: number) {
    try {
      return await this.withTimeout(client.listPrompts(), timeoutMs, 'MCP listPrompts timed out');
    } catch (error) {
      if (this.isMethodNotFoundError(error)) {
        return { prompts: [] as unknown[] };
      }
      throw error;
    }
  }

  private isMethodNotFoundError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error || '');
    return message.includes('Method not found') || message.includes('-32601');
  }
}
