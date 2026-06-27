import { BadRequestException, Injectable } from '@nestjs/common';
import { McpAdapter } from '@prisma/client';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { promises as fs } from 'fs';
import * as http from 'http';
import * as https from 'https';
import { RequestOptions } from 'https';
import { z } from 'zod';
import { McpAdaptersService } from './mcp-adapters.service';

type HeaderMap = Record<string, string>;
type StringMap = Record<string, string>;

@Injectable()
export class McpAdapterRuntimeService {
  constructor(private readonly mcpAdaptersService: McpAdaptersService) {}

  async createTransportSession(adapterId: string) {
    const adapter = await this.mcpAdaptersService.getByIdOrThrow(adapterId);
    const server = this.buildServer(adapter);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    await server.connect(transport);

    return {
      server,
      transport,
      adapter,
    };
  }

  private buildServer(adapter: McpAdapter) {
    const server = new McpServer({
      name: `adapter-${adapter.name}`,
      version: '0.1.0',
    });

    server.registerTool('describe_adapter', {
      title: 'Describe Adapter',
      description: 'Returns adapter metadata, policy, and runtime endpoint details.',
      annotations: {
        readOnlyHint: true,
      },
    }, async () => {
      const summary = this.serializeAdapter(adapter);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(summary, null, 2),
          },
        ],
        structuredContent: summary,
      };
    });

    server.registerTool('request_json', {
      title: 'Request JSON',
      description: 'Calls the attached API relative to adapter baseUrl and returns parsed JSON when possible.',
      annotations: {
        readOnlyHint: adapter.readOnly,
      },
      inputSchema: {
        method: z.string().default('GET'),
        path: z.string().default('/'),
        query: z.record(z.string(), z.string()).optional(),
        headers: z.record(z.string(), z.string()).optional(),
        bodyJson: z.unknown().optional(),
      },
    }, async ({ method, path, query, headers, bodyJson }) => {
      const result = await this.executeHttpRequest(adapter, {
        method,
        path,
        query,
        headers,
        bodyJson,
        expectJson: true,
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
        structuredContent: result,
      };
    });

    server.registerTool('request_text', {
      title: 'Request Text',
      description: 'Calls the attached API relative to adapter baseUrl and returns status, headers, and text body.',
      annotations: {
        readOnlyHint: adapter.readOnly,
      },
      inputSchema: {
        method: z.string().default('GET'),
        path: z.string().default('/'),
        query: z.record(z.string(), z.string()).optional(),
        headers: z.record(z.string(), z.string()).optional(),
        bodyText: z.string().optional(),
      },
    }, async ({ method, path, query, headers, bodyText }) => {
      const result = await this.executeHttpRequest(adapter, {
        method,
        path,
        query,
        headers,
        bodyText,
        expectJson: false,
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
        structuredContent: result,
      };
    });

    server.registerResource('adapter-config', 'adapter://config', {
      title: 'Adapter Config',
      description: 'Resolved adapter configuration exposed as an MCP resource.',
      mimeType: 'application/json',
    }, async () => ({
      contents: [
        {
          uri: 'adapter://config',
          mimeType: 'application/json',
          text: JSON.stringify(this.serializeAdapter(adapter), null, 2),
        },
      ],
    }));

    if (adapter.kind === 'docker-swarm') {
      this.registerDockerSwarmTools(server, adapter);
    }

    if (adapter.kind === 'portainer') {
      this.registerPortainerTools(server, adapter);
    }

    if (adapter.kind === 'tavily') {
      this.registerTavilyTools(server, adapter);
    }

    return server;
  }

  private registerDockerSwarmTools(server: McpServer, adapter: McpAdapter) {
    server.registerTool('swarm_info', {
      title: 'Swarm Info',
      description: 'Returns Docker Engine info including Swarm state and manager details.',
      annotations: {
        readOnlyHint: true,
      },
    }, async () => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/info',
      }),
    ));

    server.registerTool('list_services', {
      title: 'List Services',
      description: 'Lists Docker Swarm services. Optional name filter matches service name substring.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        nameContains: z.string().optional(),
      },
    }, async ({ nameContains }) => {
      const response = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/services',
      });
      const services = Array.isArray(response.body) ? response.body : [];
      const filtered = typeof nameContains === 'string' && nameContains.trim()
        ? services.filter((item) => String(item?.Spec?.Name || '').includes(nameContains.trim()))
        : services;

      return this.asToolResult({
        ...response,
        body: filtered,
      });
    });

    server.registerTool('inspect_service', {
      title: 'Inspect Service',
      description: 'Returns full Docker Swarm service inspection payload by service id or name.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        serviceId: z.string().optional(),
        serviceName: z.string().optional(),
      },
    }, async ({ serviceId, serviceName }) => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: `/services/${encodeURIComponent(this.requireOneOf({
          serviceId,
          serviceName,
        }, 'serviceId', 'serviceName'))}`,
      }),
    ));

    server.registerTool('list_nodes', {
      title: 'List Nodes',
      description: 'Lists Docker Swarm nodes.',
      annotations: {
        readOnlyHint: true,
      },
    }, async () => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/nodes',
      }),
    ));

    server.registerTool('inspect_node', {
      title: 'Inspect Node',
      description: 'Returns full Docker Swarm node inspection payload by node id.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        nodeId: z.string(),
      },
    }, async ({ nodeId }) => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: `/nodes/${encodeURIComponent(nodeId)}`,
      }),
    ));

    server.registerTool('list_tasks', {
      title: 'List Tasks',
      description: 'Lists Docker Swarm tasks. Optional service and node filters are applied client-side.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        serviceName: z.string().optional(),
        nodeId: z.string().optional(),
        desiredState: z.string().optional(),
      },
    }, async ({ serviceName, nodeId, desiredState }) => {
      const response = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/tasks',
      });
      const tasks = Array.isArray(response.body) ? response.body : [];
      const filtered = tasks.filter((item) => {
        if (serviceName && String(item?.ServiceID || item?.Spec?.ContainerSpec?.Hostname || '').trim()) {
          const name = String(item?.ServiceAnnotations?.Name || item?.Spec?.ContainerSpec?.Hostname || '');
          if (!name.includes(serviceName)) {
            return false;
          }
        }
        if (nodeId && String(item?.NodeID || '') !== nodeId) {
          return false;
        }
        if (desiredState && String(item?.DesiredState || '') !== desiredState) {
          return false;
        }
        return true;
      });

      return this.asToolResult({
        ...response,
        body: filtered,
      });
    });

    server.registerTool('inspect_task', {
      title: 'Inspect Task',
      description: 'Returns full Docker Swarm task inspection payload by task id.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        taskId: z.string(),
      },
    }, async ({ taskId }) => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: `/tasks/${encodeURIComponent(taskId)}`,
      }),
    ));

    server.registerTool('list_networks', {
      title: 'List Networks',
      description: 'Lists Docker networks visible to the Swarm manager.',
      annotations: {
        readOnlyHint: true,
      },
    }, async () => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/networks',
      }),
    ));

    server.registerTool('list_configs', {
      title: 'List Configs',
      description: 'Lists Docker Swarm configs.',
      annotations: {
        readOnlyHint: true,
      },
    }, async () => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/configs',
      }),
    ));

    server.registerTool('list_secrets', {
      title: 'List Secrets',
      description: 'Lists Docker Swarm secrets metadata.',
      annotations: {
        readOnlyHint: true,
      },
    }, async () => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/secrets',
      }),
    ));

    server.registerTool('list_stacks', {
      title: 'List Stacks',
      description: 'Builds a stack summary from service labels com.docker.stack.namespace.',
      annotations: {
        readOnlyHint: true,
      },
    }, async () => {
      const response = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/services',
      });
      const services = Array.isArray(response.body) ? response.body : [];
      const stacks = new Map<string, {
        name: string;
        services: string[];
      }>();

      for (const service of services) {
        const labels = service?.Spec?.Labels ?? {};
        const stackName = String(labels['com.docker.stack.namespace'] || '').trim();
        if (!stackName) {
          continue;
        }

        const current = stacks.get(stackName) || {
          name: stackName,
          services: [],
        };
        current.services.push(String(service?.Spec?.Name || service?.ID || 'unknown'));
        stacks.set(stackName, current);
      }

      return this.asToolResult({
        ...response,
        body: Array.from(stacks.values()).sort((a, b) => a.name.localeCompare(b.name)),
      });
    });
  }

  private registerPortainerTools(server: McpServer, adapter: McpAdapter) {
    server.registerTool('portainer_status', {
      title: 'Portainer Status',
      description: 'Returns Portainer status payload.',
      annotations: {
        readOnlyHint: true,
      },
    }, async () => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/api/status',
      }),
    ));

    server.registerTool('list_environments', {
      title: 'List Environments',
      description: 'Lists Portainer environments (endpoints).',
      annotations: {
        readOnlyHint: true,
      },
    }, async () => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/api/endpoints',
      }),
    ));

    server.registerTool('inspect_environment', {
      title: 'Inspect Environment',
      description: 'Returns Portainer environment details by id.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        environmentId: z.string().optional(),
      },
    }, async ({ environmentId }) => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: `/api/endpoints/${encodeURIComponent(this.resolvePortainerEnvironmentId(adapter, environmentId))}`,
      }),
    ));

    server.registerTool('list_portainer_stacks', {
      title: 'List Portainer Stacks',
      description: 'Lists stacks known to Portainer. Optional environment filter uses endpointId query.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        environmentId: z.string().optional(),
      },
    }, async ({ environmentId }) => {
      const resolvedEnvironmentId = environmentId?.trim() || this.getPortainerEnvironmentIdFromSettings(adapter) || undefined;
      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'GET',
          path: '/api/stacks',
          query: resolvedEnvironmentId ? { endpointId: resolvedEnvironmentId } : undefined,
        }),
      );
    });

    server.registerTool('portainer_swarm_info', {
      title: 'Portainer Swarm Info',
      description: 'Uses Portainer Docker gateway to return Docker Engine info for the selected environment.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        environmentId: z.string().optional(),
      },
    }, async ({ environmentId }) => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: this.buildPortainerDockerPath(adapter, '/info', environmentId),
      }),
    ));

    server.registerTool('list_portainer_services', {
      title: 'List Swarm Services Via Portainer',
      description: 'Lists Docker Swarm services through the Portainer Docker gateway.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        environmentId: z.string().optional(),
        nameContains: z.string().optional(),
      },
    }, async ({ environmentId, nameContains }) => {
      const response = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: this.buildPortainerDockerPath(adapter, '/services', environmentId),
      });
      const services = Array.isArray(response.body) ? response.body : [];
      const filtered = typeof nameContains === 'string' && nameContains.trim()
        ? services.filter((item) => String(item?.Spec?.Name || '').includes(nameContains.trim()))
        : services;

      return this.asToolResult({
        ...response,
        body: filtered,
      });
    });

    server.registerTool('inspect_portainer_service', {
      title: 'Inspect Swarm Service Via Portainer',
      description: 'Returns Docker Swarm service inspection payload through the Portainer Docker gateway.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        serviceId: z.string().optional(),
        serviceName: z.string().optional(),
        environmentId: z.string().optional(),
      },
    }, async ({ serviceId, serviceName, environmentId }) => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: this.buildPortainerDockerPath(
          adapter,
          `/services/${encodeURIComponent(this.requireOneOf({ serviceId, serviceName }, 'serviceId', 'serviceName'))}`,
          environmentId,
        ),
      }),
    ));

    server.registerTool('list_portainer_nodes', {
      title: 'List Swarm Nodes Via Portainer',
      description: 'Lists Docker Swarm nodes through the Portainer Docker gateway.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        environmentId: z.string().optional(),
      },
    }, async ({ environmentId }) => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: this.buildPortainerDockerPath(adapter, '/nodes', environmentId),
      }),
    ));

    server.registerTool('list_portainer_tasks', {
      title: 'List Swarm Tasks Via Portainer',
      description: 'Lists Docker Swarm tasks through the Portainer Docker gateway.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        environmentId: z.string().optional(),
        desiredState: z.string().optional(),
      },
    }, async ({ environmentId, desiredState }) => {
      const response = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: this.buildPortainerDockerPath(adapter, '/tasks', environmentId),
      });
      const tasks = Array.isArray(response.body) ? response.body : [];
      const filtered = desiredState
        ? tasks.filter((item) => String(item?.DesiredState || '') === desiredState)
        : tasks;

      return this.asToolResult({
        ...response,
        body: filtered,
      });
    });
  }

  private registerTavilyTools(server: McpServer, adapter: McpAdapter) {
    const headers = this.normalizeHeaderMap(adapter.headersJson);
    const apiKey = String(
      headers['Authorization']?.replace(/^Bearer\s+/i, '') ||
      headers['authorization']?.replace(/^Bearer\s+/i, '') ||
      this.normalizeObjectMap(adapter.settingsJson).apiKey ||
      '',
    ).trim();

    const tavilyPost = async (path: string, body: Record<string, unknown>) => {
      const result = await this.executeHttpRequest(adapter, {
        method: 'POST',
        path,
        bodyJson: apiKey ? { ...body, api_key: apiKey } : body,
        expectJson: true,
      });
      return this.asToolResult(result);
    };

    server.registerTool('web_search', {
      title: 'Web Search',
      description:
        'Searches the internet via Tavily and returns relevant results with titles, URLs, and content snippets. '
        + 'Use this whenever the user asks about current events, recent data, external information, or anything that requires up-to-date knowledge from the web.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        query: z.string().describe('The search query'),
        search_depth: z.enum(['basic', 'advanced']).optional().describe('basic (faster) or advanced (deeper, more results). Default: basic.'),
        max_results: z.number().int().min(1).max(20).optional().describe('Number of results to return. Default: 5.'),
        include_answer: z.boolean().optional().describe('Include a short AI-generated answer summary. Default: true.'),
        include_domains: z.array(z.string()).optional().describe('Restrict results to these domains.'),
        exclude_domains: z.array(z.string()).optional().describe('Exclude results from these domains.'),
      },
    }, async ({ query, search_depth, max_results, include_answer, include_domains, exclude_domains }) => {
      return tavilyPost('/search', {
        query,
        search_depth: search_depth ?? 'basic',
        max_results: max_results ?? 5,
        include_answer: include_answer ?? true,
        ...(include_domains?.length ? { include_domains } : {}),
        ...(exclude_domains?.length ? { exclude_domains } : {}),
      });
    });

    server.registerTool('web_extract', {
      title: 'Extract Web Page Content',
      description:
        'Extracts the full text content of one or more URLs using Tavily. '
        + 'Use this to read the content of a specific webpage when you have the URL.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        urls: z.array(z.string()).min(1).max(10).describe('List of URLs to extract content from.'),
      },
    }, async ({ urls }) => {
      return tavilyPost('/extract', { urls });
    });
  }

  private serializeAdapter(adapter: McpAdapter) {
    return {
      id: adapter.id,
      name: adapter.name,
      kind: adapter.kind,
      status: adapter.status,
      baseUrl: adapter.baseUrl,
      schemaUrl: adapter.schemaUrl,
      authType: adapter.authType,
      readOnly: adapter.readOnly,
      headers: this.normalizeHeaderMap(adapter.headersJson),
      settings: this.normalizeObjectMap(adapter.settingsJson),
      notes: adapter.notes,
    };
  }

  private asToolResult(payload: Record<string, unknown>) {
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(payload, null, 2),
        },
      ],
      structuredContent: payload,
    };
  }

  private async executeJsonRequest(
    adapter: McpAdapter,
    input: {
      method: string;
      path: string;
      query?: Record<string, string>;
      headers?: Record<string, string>;
      bodyJson?: unknown;
    },
  ) {
    return await this.executeHttpRequest(adapter, {
      ...input,
      expectJson: true,
    });
  }

  private async executeHttpRequest(
    adapter: McpAdapter,
    input: {
      method: string;
      path: string;
      query?: Record<string, string>;
      headers?: Record<string, string>;
      bodyJson?: unknown;
      bodyText?: string;
      expectJson: boolean;
    },
  ) {
    const settings = this.normalizeObjectMap(adapter.settingsJson);
    const baseUrl = this.resolveAdapterBaseUrl(adapter, settings);
    if (!baseUrl) {
      throw new BadRequestException('Adapter baseUrl is required for HTTP tools');
    }

    const method = String(input.method || 'GET').trim().toUpperCase() || 'GET';
    this.assertMethodAllowed(adapter, method);

    const url = this.buildTargetUrl(baseUrl, input.path, input.query);
    const headers = this.buildRequestHeaders(adapter, input.headers, input.bodyJson, input.bodyText);
    const requestBody = input.bodyJson !== undefined
      ? JSON.stringify(input.bodyJson)
      : input.bodyText !== undefined
        ? input.bodyText
        : undefined;

    if (requestBody !== undefined && !headers['Content-Length'] && !headers['content-length']) {
      headers['Content-Length'] = Buffer.byteLength(requestBody).toString();
    }

    const response = await this.sendHttpRequest(url, {
      method,
      headers,
      body: requestBody,
    }, settings);
    const contentType = response.headers['content-type'] || '';
    const responseText = response.bodyText;

    let parsedJson: unknown = null;
    if (responseText && (input.expectJson || contentType.includes('application/json'))) {
      try {
        parsedJson = JSON.parse(responseText);
      } catch {
        parsedJson = null;
      }
    }

    return {
      ok: response.statusCode >= 200 && response.statusCode < 300,
      status: response.statusCode,
      statusText: response.statusMessage,
      method,
      url: url.toString(),
      contentType,
      headers: response.headers,
      body: parsedJson ?? responseText,
    };
  }

  private async sendHttpRequest(
    url: URL,
    input: {
      method: string;
      headers: HeaderMap;
      body?: string;
    },
    settings: StringMap,
  ): Promise<{
    statusCode: number;
    statusMessage: string;
    headers: HeaderMap;
    bodyText: string;
  }> {
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const tlsOptions = isHttps ? await this.buildTlsRequestOptions(settings) : {};

    return await new Promise((resolve, reject) => {
      const req = transport.request(url, {
        method: input.method,
        headers: input.headers,
        ...tlsOptions,
      } as RequestOptions, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode || 0,
            statusMessage: res.statusMessage || '',
            headers: this.normalizeNodeHeaders(res.headers),
            bodyText: Buffer.concat(chunks).toString('utf8'),
          });
        });
      });

      req.on('error', reject);

      if (input.body !== undefined) {
        req.write(input.body);
      }

      req.end();
    });
  }

  private buildTargetUrl(baseUrl: string, pathValue: string, query?: Record<string, string>) {
    const target = new URL(pathValue || '/', baseUrl);

    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (!key.trim()) {
          continue;
        }
        target.searchParams.set(key, value);
      }
    }

    return target;
  }

  private buildRequestHeaders(
    adapter: McpAdapter,
    inputHeaders: Record<string, string> | undefined,
    bodyJson: unknown,
    bodyText: string | undefined,
  ): HeaderMap {
    const headers: HeaderMap = {
      ...this.normalizeHeaderMap(adapter.headersJson),
      ...(inputHeaders ?? {}),
    };

    if (bodyJson !== undefined && !headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }

    if (bodyText !== undefined && !headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'text/plain; charset=utf-8';
    }

    return headers;
  }

  private resolveAdapterBaseUrl(adapter: McpAdapter, settings: StringMap) {
    if (adapter.kind === 'docker-swarm') {
      const rawBaseUrl = String(settings.managerEndpoint || adapter.baseUrl || '').trim();
      return this.withDockerApiVersion(rawBaseUrl, settings, adapter.kind);
    }

    if (adapter.kind === 'portainer') {
      return String(settings.portainerUrl || adapter.baseUrl || '').trim();
    }

    return String(adapter.baseUrl || '').trim();
  }

  private assertMethodAllowed(adapter: McpAdapter, method: string) {
    if (!adapter.readOnly) {
      return;
    }

    const readOnlyMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
    if (!readOnlyMethods.has(method)) {
      throw new BadRequestException(`Method ${method} is not allowed for read-only adapter`);
    }
  }

  private normalizeHeaderMap(value: unknown): HeaderMap {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(value)
        .filter(([key, item]) => key.trim() && typeof item === 'string')
        .map(([key, item]) => [key.trim(), item.trim()]),
    );
  }

  private normalizeObjectMap(value: unknown): Record<string, string> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(value)
        .filter(([key, item]) => key.trim() && item != null)
        .map(([key, item]) => [key.trim(), String(item).trim()])
        .filter(([key, item]) => key && item),
    );
  }

  private withDockerApiVersion(
    baseUrl: string,
    settings: StringMap,
    kind: string,
  ) {
    if (!baseUrl) {
      return '';
    }

    if (kind !== 'docker-swarm') {
      return baseUrl;
    }

    const apiVersion = String(settings.apiVersion || '').trim();
    if (!apiVersion) {
      return baseUrl;
    }

    const normalizedVersion = apiVersion.startsWith('v') ? apiVersion : `v${apiVersion}`;
    const url = new URL(baseUrl);
    const currentPath = url.pathname.replace(/\/$/, '');
    if (!currentPath || currentPath === '/') {
      url.pathname = `/${normalizedVersion}`;
      return url.toString();
    }

    if (currentPath.endsWith(`/${normalizedVersion}`) || currentPath === `/${normalizedVersion}`) {
      return url.toString();
    }

    url.pathname = `${currentPath}/${normalizedVersion}`;
    return url.toString();
  }

  private getPortainerEnvironmentIdFromSettings(adapter: McpAdapter) {
    const settings = this.normalizeObjectMap(adapter.settingsJson);
    return String(settings.portainerEnvironmentId || '').trim();
  }

  private resolvePortainerEnvironmentId(adapter: McpAdapter, environmentId?: string) {
    const value = String(environmentId || this.getPortainerEnvironmentIdFromSettings(adapter) || '').trim();
    if (!value) {
      throw new BadRequestException('Portainer environmentId is required');
    }
    return value;
  }

  private buildPortainerDockerPath(adapter: McpAdapter, dockerPath: string, environmentId?: string) {
    const settings = this.normalizeObjectMap(adapter.settingsJson);
    const useGateway = String(settings.portainerUseGateway || 'true').trim() !== 'false';
    if (!useGateway) {
      throw new BadRequestException('Portainer Docker gateway is disabled for this adapter');
    }

    const resolvedEnvironmentId = this.resolvePortainerEnvironmentId(adapter, environmentId);
    const normalizedPath = dockerPath.startsWith('/') ? dockerPath : `/${dockerPath}`;
    const apiVersion = String(settings.portainerGatewayApiVersion || '').trim();
    const versionPrefix = apiVersion
      ? `/${apiVersion.startsWith('v') ? apiVersion : `v${apiVersion}`}`
      : '';

    return `/api/endpoints/${encodeURIComponent(resolvedEnvironmentId)}/docker${versionPrefix}${normalizedPath}`;
  }

  private async buildTlsRequestOptions(settings: StringMap): Promise<RequestOptions> {
    const tlsMode = String(settings.tlsMode || 'https').trim() || 'https';
    if (tlsMode === 'http' || tlsMode === 'https') {
      return {};
    }

    if (tlsMode === 'https_insecure') {
      return {
        rejectUnauthorized: false,
      };
    }

    if (tlsMode !== 'mtls_external') {
      return {};
    }

    const certPath = String(settings.tlsCertPath || '').trim();
    const keyPath = String(settings.tlsKeyPath || '').trim();
    if (!certPath || !keyPath) {
      throw new BadRequestException('tlsCertPath and tlsKeyPath are required for mtls_external');
    }

    const [cert, key, ca] = await Promise.all([
      fs.readFile(certPath),
      fs.readFile(keyPath),
      settings.tlsCaPath ? fs.readFile(String(settings.tlsCaPath).trim()) : Promise.resolve<Buffer | undefined>(undefined),
    ]);

    return {
      cert,
      key,
      ...(ca ? { ca } : {}),
      ...(settings.tlsServerName ? { servername: String(settings.tlsServerName).trim() } : {}),
      rejectUnauthorized: settings.tlsRejectUnauthorized === 'false' ? false : true,
    };
  }

  private normalizeNodeHeaders(headers: http.IncomingHttpHeaders): HeaderMap {
    return Object.fromEntries(
      Object.entries(headers)
        .flatMap(([key, value]) => {
          if (!key.trim() || value == null) {
            return [];
          }
          if (Array.isArray(value)) {
            return [[key.trim(), value.join(', ')]];
          }
          return [[key.trim(), String(value)]];
        }),
    );
  }

  private requireOneOf(
    values: Record<string, string | undefined>,
    ...keys: string[]
  ) {
    for (const key of keys) {
      const value = values[key];
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
    }

    throw new BadRequestException(`One of ${keys.join(', ')} is required`);
  }
}
