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

    const listEnvironmentsHandler = async () => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/api/endpoints',
      }),
    );

    server.registerTool('list_environments', {
      title: 'List Environments',
      description: 'Lists Portainer environments (endpoints). Use this only when you need to discover available environments. If the adapter already has a default environmentId configured, most tools can be called without this step.',
      annotations: {
        readOnlyHint: true,
      },
    }, listEnvironmentsHandler);

    server.registerTool('list_portainer_environments', {
      title: 'List Portainer Environments',
      description: 'Compatibility alias for list_environments. Lists Portainer environments (endpoints).',
      annotations: {
        readOnlyHint: true,
      },
    }, listEnvironmentsHandler);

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

    server.registerTool('list_portainer_templates', {
      title: 'List Portainer Templates',
      description:
        'Lists Portainer templates available for deployment. '
        + 'Includes both built-in templates and custom templates created manually in Portainer.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        source: z.enum(['all', 'builtin', 'custom']).optional().describe(
          'Which template source to list. Default: all.',
        ),
        search: z.string().optional().describe(
          'Optional case-insensitive title/description filter.',
        ),
      },
    }, async ({ source, search }) => {
      const sourceMode = source ?? 'all';
      const searchNeedle = String(search || '').trim().toLowerCase();
      const items: Array<Record<string, unknown>> = [];

      if (sourceMode === 'all' || sourceMode === 'builtin') {
        const response = await this.executeJsonRequest(adapter, {
          method: 'GET',
          path: '/api/templates',
        });
        const templates = Array.isArray((response.body as Record<string, unknown>)?.templates)
          ? ((response.body as Record<string, unknown>).templates as Array<Record<string, unknown>>)
          : [];

        for (const item of templates) {
          items.push({
            id: item.id,
            source: 'builtin',
            title: item.title,
            description: item.description,
            type: item.type,
            categories: item.categories,
            platform: item.platform,
            image: item.image,
            repository: item.repository,
            stackFile: item.stackFile,
            ports: item.ports,
            env: item.env,
            administratorOnly: item.administrator_only,
          });
        }
      }

      if (sourceMode === 'all' || sourceMode === 'custom') {
        const response = await this.executeJsonRequest(adapter, {
          method: 'GET',
          path: '/api/custom_templates',
        });
        const templates = Array.isArray(response.body)
          ? (response.body as Array<Record<string, unknown>>)
          : [];

        for (const item of templates) {
          items.push({
            id: item.Id,
            source: 'custom',
            title: item.Title,
            description: item.Description,
            note: item.Note,
            type: item.Type,
            platform: item.Platform,
            entryPoint: item.EntryPoint,
            projectPath: item.ProjectPath,
            variables: item.Variables,
            isComposeFormat: item.IsComposeFormat,
            edgeTemplate: item.EdgeTemplate,
          });
        }
      }

      const filtered = searchNeedle
        ? items.filter((item) =>
          `${String(item.title || '')} ${String(item.description || '')}`.toLowerCase().includes(searchNeedle))
        : items;

      return this.asToolResult({
        ok: true,
        source: sourceMode,
        count: filtered.length,
        items: filtered,
      });
    });

    server.registerTool('inspect_portainer_template', {
      title: 'Inspect Portainer Template',
      description:
        'Returns details for a built-in or custom Portainer template. '
        + 'For custom templates you can also include the docker-compose file content.',
      annotations: {
        readOnlyHint: true,
      },
      inputSchema: {
        templateId: z.coerce.number().int().describe('Template id from list_portainer_templates. Accepts numeric strings.'),
        source: z.enum(['builtin', 'custom']).optional().describe(
          'Template source. Default: custom.',
        ),
        includeFile: z.boolean().optional().describe(
          'For custom templates, also fetch FileContent from Portainer.',
        ),
      },
    }, async ({ templateId, source, includeFile }) => {
      const sourceMode = source ?? 'custom';

      if (sourceMode === 'custom') {
        const response = await this.executeJsonRequest(adapter, {
          method: 'GET',
          path: `/api/custom_templates/${templateId}`,
        });
        const body = response.body as Record<string, unknown>;

        let fileContent = '';
        if (includeFile) {
          const fileResponse = await this.executeJsonRequest(adapter, {
            method: 'GET',
            path: `/api/custom_templates/${templateId}/file`,
          });
          fileContent = String((fileResponse.body as Record<string, unknown>)?.FileContent || '');
        }

        return this.asToolResult({
          ok: response.ok,
          source: 'custom',
          template: {
            id: body.Id,
            title: body.Title,
            description: body.Description,
            note: body.Note,
            type: body.Type,
            platform: body.Platform,
            entryPoint: body.EntryPoint,
            projectPath: body.ProjectPath,
            variables: body.Variables,
            isComposeFormat: body.IsComposeFormat,
            edgeTemplate: body.EdgeTemplate,
            ...(includeFile ? { fileContent } : {}),
          },
        });
      }

      const response = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: '/api/templates',
      });
      const templates = Array.isArray((response.body as Record<string, unknown>)?.templates)
        ? ((response.body as Record<string, unknown>).templates as Array<Record<string, unknown>>)
        : [];
      const match = templates.find((item) => Number(item.id) === Number(templateId));
      if (!match) {
        throw new BadRequestException(`Portainer built-in template ${templateId} not found`);
      }

      return this.asToolResult({
        ok: true,
        source: 'builtin',
        template: match,
      });
    });

    server.registerTool('deploy_portainer_template', {
      title: 'Deploy Portainer Custom Template',
      description:
        'Deploys a Portainer custom template by reading its compose file from Portainer and creating/updating a stack. '
        + 'Use this when a reusable template already exists in Portainer. '
        + 'This tool currently supports custom templates because they expose file content via the Portainer API.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        templateId: z.coerce.number().int().describe(
          'Custom template id from list_portainer_templates or inspect_portainer_template.',
        ),
        stackName: z.string().describe(
          'Target stack name to create or update in Portainer.',
        ),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
        mode: z.enum(['auto', 'standalone', 'swarm']).optional().describe(
          'Deployment mode. auto inspects the environment and picks swarm when the node is a swarm manager, otherwise standalone.',
        ),
        update: z.boolean().optional().describe(
          'Set true to update an existing stack instead of creating. Requires stackId.',
        ),
        stackId: z.coerce.number().int().optional().describe(
          'Numeric Portainer stack ID. Required when update=true. Get it from list_portainer_stacks.',
        ),
        swarmId: z.string().optional().describe(
          'Swarm cluster id. Leave empty to auto-detect in swarm mode.',
        ),
        variablesJson: z.record(z.string(), z.string()).optional().describe(
          'Optional placeholder values to inject into the custom template file before deployment.',
        ),
      },
    }, async ({ templateId, stackName, environmentId, mode, update, stackId, swarmId, variablesJson }) => {
      const templateResponse = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: `/api/custom_templates/${templateId}`,
      });
      const templateBody = templateResponse.body as Record<string, unknown>;

      const fileResponse = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: `/api/custom_templates/${templateId}/file`,
      });
      const rawCompose = String((fileResponse.body as Record<string, unknown>)?.FileContent || '').trim();
      if (!rawCompose) {
        throw new BadRequestException(`Custom template ${templateId} has no FileContent`);
      }

      const composeContent = this.applyPortainerTemplateVariables(rawCompose, variablesJson);
      const resolvedEnvId = this.resolvePortainerEnvironmentId(adapter, environmentId);
      const requestedMode = mode ?? 'auto';

      let resolvedMode: 'standalone' | 'swarm' = requestedMode === 'standalone' ? 'standalone' : 'swarm';
      let resolvedSwarmId = String(swarmId || '').trim();

      if (requestedMode === 'auto' || requestedMode === 'swarm') {
        const infoResponse = await this.executeJsonRequest(adapter, {
          method: 'GET',
          path: this.buildPortainerDockerPath(adapter, '/info', resolvedEnvId),
        });
        const infoBody = infoResponse.body as Record<string, unknown>;
        const swarm = (infoBody?.Swarm as Record<string, unknown> | undefined) || {};
        const localNodeState = String(swarm.LocalNodeState || '').trim().toLowerCase();
        const controlAvailable = swarm.ControlAvailable === true;
        const cluster = (swarm.Cluster as Record<string, unknown> | undefined) || {};
        const detectedSwarmId = String(cluster.ID || '').trim();

        if (requestedMode === 'swarm') {
          resolvedMode = 'swarm';
          resolvedSwarmId = resolvedSwarmId || detectedSwarmId;
        } else if (localNodeState === 'active' && controlAvailable) {
          resolvedMode = 'swarm';
          resolvedSwarmId = detectedSwarmId;
        } else {
          resolvedMode = 'standalone';
        }
      }

      const env = Object.entries(variablesJson || {}).map(([name, value]) => ({ name, value }));

      if (resolvedMode === 'swarm') {
        if (update && stackId != null) {
          return this.asToolResult(
            await this.executeJsonRequest(adapter, {
              method: 'PUT',
              path: `/api/stacks/${stackId}`,
              query: { endpointId: resolvedEnvId },
              bodyJson: {
                StackFileContent: composeContent,
                Env: env,
                Prune: false,
              },
            }),
          );
        }

        return this.asToolResult(
          await this.executeJsonRequest(adapter, {
            method: 'POST',
            path: '/api/stacks/create/swarm/string',
            query: { endpointId: resolvedEnvId },
            bodyJson: {
              Name: stackName,
              SwarmID: resolvedSwarmId,
              StackFileContent: composeContent,
              Env: env,
              FromAppTemplate: true,
              ...(templateBody.Title ? { FromAppTemplateID: Number(templateId) } : {}),
            },
          }),
        );
      }

      if (update && stackId != null) {
        return this.asToolResult(
          await this.executeJsonRequest(adapter, {
            method: 'PUT',
            path: `/api/stacks/${stackId}`,
            query: { endpointId: resolvedEnvId },
            bodyJson: {
              StackFileContent: composeContent,
              Env: env,
              Prune: false,
            },
          }),
        );
      }

      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'POST',
          path: '/api/stacks/create/standalone/string',
          query: { endpointId: resolvedEnvId },
          bodyJson: {
            Name: stackName,
            StackFileContent: composeContent,
            Env: env,
            FromAppTemplate: true,
            ...(templateBody.Title ? { FromAppTemplateID: Number(templateId) } : {}),
          },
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

    // ── Image management ──────────────────────────────────────────────────────

    server.registerTool('list_images', {
      title: 'List Docker Images',
      description:
        'Lists all Docker images available locally on the environment (equivalent to `docker images`).\n'
        + 'Returns image ID, repository tags, size, and creation date.\n'
        + 'Use this to check which images are already pulled before deploying a service.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
        all: z.boolean().optional().describe(
          'Include intermediate/dangling images. Default: false (only named images).',
        ),
      },
    }, async ({ environmentId, all }) => {
      const query: Record<string, string> = {};
      if (all) query['all'] = '1';
      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'GET',
          path: this.buildPortainerDockerPath(adapter, '/images/json', environmentId),
          query,
        }),
      );
    });

    server.registerTool('pull_image', {
      title: 'Pull Docker Image',
      description:
        'Pulls a Docker image from a registry into the environment (equivalent to `docker pull`).\n'
        + 'The image is downloaded but no container or service is started.\n'
        + 'Examples:\n'
        + '  image="nginx:latest"          — pull from Docker Hub\n'
        + '  image="myregistry.com/app:v2" — pull from private registry\n'
        + 'Returns streaming JSON lines; look for {"status":"Pull complete"} to confirm success.\n'
        + 'IMPORTANT: This does NOT start a container. Use deploy_stack or create_service after pulling.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        image: z.string().describe(
          'Full image reference including tag, e.g. "nginx:latest", "redis:7-alpine", "myregistry.com/myapp:v1.2.3".',
        ),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
      },
    }, async ({ image, environmentId }) => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'POST',
        path: this.buildPortainerDockerPath(adapter, '/images/create', environmentId),
        query: { fromImage: image },
      }),
    ));

    server.registerTool('remove_image', {
      title: 'Remove Docker Image',
      description:
        'Removes a Docker image from the environment (equivalent to `docker rmi`).\n'
        + 'Use list_images first to get the image ID or full tag.\n'
        + 'Will fail if a container is still using the image — stop/remove the container first.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        imageId: z.string().describe(
          'Image ID (sha256:…) or name:tag, e.g. "nginx:latest" or "sha256:abc123...".',
        ),
        force: z.boolean().optional().describe(
          'Force removal even if the image is tagged multiple times. Default: false.',
        ),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
      },
    }, async ({ imageId, force, environmentId }) => {
      const query: Record<string, string> = {};
      if (force) query['force'] = '1';
      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'DELETE',
          path: this.buildPortainerDockerPath(adapter, `/images/${encodeURIComponent(imageId)}`, environmentId),
          query,
        }),
      );
    });

    // ── Container management ──────────────────────────────────────────────────

    server.registerTool('list_containers', {
      title: 'List Docker Containers',
      description:
        'Lists Docker containers on the environment (equivalent to `docker ps` or `docker ps -a`).\n'
        + 'Returns container ID, name, image, status, and port bindings.\n'
        + 'Use this to find a container ID before stopping/starting/removing it.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
        all: z.boolean().optional().describe(
          'Include stopped containers. Default: false (running only).',
        ),
        nameContains: z.string().optional().describe(
          'Filter containers whose name contains this string.',
        ),
      },
    }, async ({ environmentId, all, nameContains }) => {
      const query: Record<string, string> = {};
      if (all) query['all'] = '1';
      const response = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: this.buildPortainerDockerPath(adapter, '/containers/json', environmentId),
        query,
      });
      const containers = Array.isArray(response.body) ? response.body : [];
      const filtered = nameContains
        ? containers.filter((c) =>
            (c?.Names as string[] ?? []).some((n: string) => n.includes(nameContains)),
          )
        : containers;
      return this.asToolResult({ ...response, body: filtered });
    });

    server.registerTool('inspect_container', {
      title: 'Inspect Docker Container',
      description:
        'Returns detailed information about a container: config, mounts, network settings, environment variables.\n'
        + 'Equivalent to `docker inspect <containerId>`.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        containerId: z.string().describe('Container ID or name.'),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
      },
    }, async ({ containerId, environmentId }) => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: this.buildPortainerDockerPath(
          adapter,
          `/containers/${encodeURIComponent(containerId)}/json`,
          environmentId,
        ),
      }),
    ));

    server.registerTool('container_logs', {
      title: 'Get Docker Container Logs',
      description:
        'Returns stdout/stderr logs of a container.\n'
        + 'Use this to debug a failing container or check application output.\n'
        + 'Equivalent to `docker logs <containerId> --tail 100`.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        containerId: z.string().describe('Container ID or name.'),
        tail: z.number().int().min(1).max(1000).optional().describe(
          'Number of lines from the end of the logs. Default: 100.',
        ),
        since: z.string().optional().describe(
          'Return logs since this timestamp (RFC3339) or relative time (e.g. "5m", "1h").',
        ),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
      },
    }, async ({ containerId, tail, since, environmentId }) => {
      const query: Record<string, string> = {
        stdout: '1',
        stderr: '1',
        tail: String(tail ?? 100),
        timestamps: '1',
      };
      if (since) query['since'] = since;
      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'GET',
          path: this.buildPortainerDockerPath(
            adapter,
            `/containers/${encodeURIComponent(containerId)}/logs`,
            environmentId,
          ),
          query,
        }),
      );
    });

    server.registerTool('container_action', {
      title: 'Start / Stop / Restart / Pause / Remove Container',
      description:
        'Performs a lifecycle action on a Docker container.\n'
        + 'Actions:\n'
        + '  "start"   — start a stopped container\n'
        + '  "stop"    — gracefully stop a running container (sends SIGTERM, waits 10s, then SIGKILL)\n'
        + '  "restart" — stop + start\n'
        + '  "pause"   — freeze the container processes\n'
        + '  "unpause" — unfreeze the container processes\n'
        + '  "kill"    — send SIGKILL immediately\n'
        + '  "remove"  — delete the container (must be stopped first unless force=true)\n'
        + 'Use list_containers first to find the containerId.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        containerId: z.string().describe('Container ID or name.'),
        action: z.enum(['start', 'stop', 'restart', 'pause', 'unpause', 'kill', 'remove']).describe(
          'Lifecycle action to perform.',
        ),
        force: z.boolean().optional().describe(
          'For "remove": force delete even if running. For "stop": skip graceful period. Default: false.',
        ),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
      },
    }, async ({ containerId, action, force, environmentId }) => {
      const id = encodeURIComponent(containerId);
      const method = action === 'remove' ? 'DELETE' : 'POST';
      const actionPath = action === 'remove' ? '' : `/${action}`;
      const query: Record<string, string> = {};
      if (force) query['force'] = '1';
      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method,
          path: this.buildPortainerDockerPath(
            adapter,
            `/containers/${id}${actionPath}`,
            environmentId,
          ),
          query,
        }),
      );
    });

    // ── Stack management ──────────────────────────────────────────────────────

    server.registerTool('deploy_stack', {
      title: 'Deploy or Update a Docker Swarm Stack via Portainer',
      description:
        'Creates a new SWARM stack from a docker-compose YAML string, or updates an existing one.\n'
        + 'REQUIRES Docker Swarm mode. If portainer_swarm_info returns an error or no SwarmID — use deploy_compose instead.\n'
        + '\n'
        + 'Steps:\n'
        + '  1. If the adapter does not already have a default environmentId configured, call list_environments to get one.\n'
        + '  2. Call portainer_swarm_info — if it fails or Swarm is inactive, stop and use deploy_compose.\n'
        + '  3. Call list_portainer_stacks to check if stack already exists.\n'
        + '  4. Existing stack: call with update=true + stackId. New stack: update=false.\n'
        + '\n'
        + 'After deployment call list_portainer_services to verify.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        stackName: z.string().describe(
          'Stack name (letters, digits, hyphens). Used as the Docker Compose project name.',
        ),
        composeContent: z.string().describe(
          'Full docker-compose.yml content as a plain string. Use \\n for line breaks.',
        ),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
        swarmId: z.string().optional().describe(
          'Swarm cluster ID (Swarm.Cluster.ID from portainer_swarm_info). Required for new stacks on Swarm. Leave empty if adapter has a default.',
        ),
        update: z.boolean().optional().describe(
          'Set true to update an existing stack instead of creating. Requires stackId.',
        ),
        stackId: z.number().int().optional().describe(
          'Numeric Portainer stack ID. Required when update=true. Get it from list_portainer_stacks.',
        ),
        envVars: z.array(z.object({
          name: z.string(),
          value: z.string(),
        })).optional().describe(
          'Environment variables to pass to the stack. Each item: { name, value }.',
        ),
      },
    }, async ({ stackName, composeContent, environmentId, swarmId, update, stackId, envVars }) => {
      const resolvedEnvId = this.resolvePortainerEnvironmentId(adapter, environmentId);
      const env = envVars ?? [];

      if (update && stackId != null) {
        return this.asToolResult(
          await this.executeJsonRequest(adapter, {
            method: 'PUT',
            path: `/api/stacks/${stackId}`,
            query: { endpointId: resolvedEnvId },
            bodyJson: {
              StackFileContent: composeContent,
              Env: env.map((e) => ({ name: e.name, value: e.value })),
              Prune: false,
            },
          }),
        );
      }

      const settings = this.normalizeObjectMap(adapter.settingsJson);
      const resolvedSwarmId = swarmId?.trim() || String(settings.portainerSwarmId || '').trim();

      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'POST',
          path: '/api/stacks/create/swarm/string',
          query: { endpointId: resolvedEnvId },
          bodyJson: {
            Name: stackName,
            SwarmID: resolvedSwarmId,
            StackFileContent: composeContent,
            Env: env.map((e) => ({ name: e.name, value: e.value })),
          },
        }),
      );
    });

    server.registerTool('remove_stack', {
      title: 'Remove a Portainer Stack',
      description:
        'Removes a deployed Portainer stack and stops all its containers.\n'
        + 'Use list_portainer_stacks to find the numeric stackId first.\n'
        + 'CAUTION: This removes all containers in the stack. Ask the user to confirm before calling.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        stackId: z.number().int().describe(
          'Numeric Portainer stack ID from list_portainer_stacks.',
        ),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
      },
    }, async ({ stackId, environmentId }) => {
      const resolvedEnvId = this.resolvePortainerEnvironmentId(adapter, environmentId);
      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'DELETE',
          path: `/api/stacks/${stackId}`,
          query: { endpointId: resolvedEnvId },
        }),
      );
    });

    // ── Standalone compose deployment (non-Swarm) ─────────────────────────────

    server.registerTool('deploy_compose', {
      title: 'Deploy a Standalone Docker Compose Stack (non-Swarm)',
      description:
        'Deploys a multi-container application via docker-compose on a STANDALONE (non-Swarm) Docker host.\n'
        + 'Use this when portainer_swarm_info fails or the environment is not a Swarm manager.\n'
        + 'This is the correct tool for single-node Docker hosts.\n'
        + '\n'
        + 'Steps:\n'
        + '  1. If the adapter does not already have a default environmentId configured, call list_environments to get one.\n'
        + '  2. Call portainer_swarm_info — if it returns an error, this environment is standalone → use this tool.\n'
        + '  3. Call list_portainer_stacks to check if the stack already exists.\n'
        + '  4. Existing stack: call with update=true + stackId. New stack: update=false.\n'
        + '\n'
        + 'Images are pulled automatically by Portainer when the stack is created.\n'
        + 'You do NOT need to call pull_image separately before deploy_compose.\n'
        + '\n'
        + 'After deployment call list_containers to verify containers are running.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        stackName: z.string().describe(
          'Stack name (letters, digits, hyphens). Used as the Docker Compose project name.',
        ),
        composeContent: z.string().describe(
          'Full docker-compose.yml content as a plain string. Use \\n for line breaks. Do not include "build:" — only pre-built images.',
        ),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
        update: z.boolean().optional().describe(
          'Set true to update an existing standalone stack. Requires stackId.',
        ),
        stackId: z.number().int().optional().describe(
          'Numeric Portainer stack ID. Required when update=true. Get it from list_portainer_stacks.',
        ),
        envVars: z.array(z.object({
          name: z.string(),
          value: z.string(),
        })).optional().describe(
          'Environment variables to pass to the stack. Each item: { name, value }.',
        ),
      },
    }, async ({ stackName, composeContent, environmentId, update, stackId, envVars }) => {
      const resolvedEnvId = this.resolvePortainerEnvironmentId(adapter, environmentId);
      const env = (envVars ?? []).map((e) => ({ name: e.name, value: e.value }));

      if (update && stackId != null) {
        return this.asToolResult(
          await this.executeJsonRequest(adapter, {
            method: 'PUT',
            path: `/api/stacks/${stackId}`,
            query: { endpointId: resolvedEnvId },
            bodyJson: {
              StackFileContent: composeContent,
              Env: env,
              Prune: false,
            },
          }),
        );
      }

      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'POST',
          path: '/api/stacks/create/standalone/string',
          query: { endpointId: resolvedEnvId },
          bodyJson: {
            Name: stackName,
            StackFileContent: composeContent,
            Env: env,
          },
        }),
      );
    });

    // ── Swarm service management ──────────────────────────────────────────────

    server.registerTool('create_service', {
      title: 'Create a Docker Swarm Service',
      description:
        'Creates a single Docker Swarm service directly (without a Compose file).\n'
        + 'Use this for simple single-image deployments. For multi-container apps use deploy_stack.\n'
        + '\n'
        + 'Steps:\n'
        + '  1. If the adapter does not already have a default environmentId configured, call list_environments to get one.\n'
        + '  2. Optionally call pull_image first if the image is not yet on the host.\n'
        + '  3. Call this tool with image, serviceName, and optional ports.\n'
        + '  4. Confirm with list_portainer_services.\n'
        + '\n'
        + 'Port mapping format: [{ publishedPort: 80, targetPort: 8080 }]',
      annotations: { readOnlyHint: false },
      inputSchema: {
        serviceName: z.string().describe(
          'Unique service name (used as DNS name inside the overlay network).',
        ),
        image: z.string().describe('Docker image with tag, e.g. "nginx:latest".'),
        replicas: z.number().int().min(1).optional().describe(
          'Number of replicas. Default: 1.',
        ),
        ports: z.array(z.object({
          publishedPort: z.number().int().describe('Host port to expose.'),
          targetPort: z.number().int().describe('Container port.'),
          protocol: z.enum(['tcp', 'udp']).optional().describe('Default: tcp.'),
        })).optional().describe('Port mappings to publish.'),
        envVars: z.array(z.object({
          name: z.string(),
          value: z.string(),
        })).optional().describe('Environment variables for the container.'),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
      },
    }, async ({ serviceName, image, replicas, ports, envVars, environmentId }) => {
      const portSpecs = (ports ?? []).map((p) => ({
        PublishedPort: p.publishedPort,
        TargetPort: p.targetPort,
        Protocol: p.protocol ?? 'tcp',
      }));
      const envSpec = (envVars ?? []).map((e) => `${e.name}=${e.value}`);
      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'POST',
          path: this.buildPortainerDockerPath(adapter, '/services/create', environmentId),
          bodyJson: {
            Name: serviceName,
            TaskTemplate: {
              ContainerSpec: {
                Image: image,
                ...(envSpec.length ? { Env: envSpec } : {}),
              },
            },
            Mode: { Replicated: { Replicas: replicas ?? 1 } },
            ...(portSpecs.length
              ? { EndpointSpec: { Ports: portSpecs } }
              : {}),
          },
        }),
      );
    });

    server.registerTool('update_service_image', {
      title: 'Update Docker Swarm Service Image',
      description:
        'Updates the image of an existing Swarm service to a new tag (rolling update).\n'
        + 'Equivalent to `docker service update --image <newImage> <serviceName>`.\n'
        + 'Steps:\n'
        + '  1. Call inspect_portainer_service to get the current service spec and Version.Index.\n'
        + '  2. Call this tool with the serviceId and new image.\n'
        + 'The service will restart replicas one by one with the new image.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        serviceId: z.string().describe('Service ID or name from list_portainer_services.'),
        image: z.string().describe('New image reference, e.g. "myapp:v2.1.0".'),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
      },
    }, async ({ serviceId, image, environmentId }) => {
      // First inspect to get current spec + version
      const inspectResult = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: this.buildPortainerDockerPath(
          adapter,
          `/services/${encodeURIComponent(serviceId)}`,
          environmentId,
        ),
      });
      const spec = (inspectResult.body as Record<string, unknown>)?.Spec as Record<string, unknown> ?? {};
      const version = ((inspectResult.body as Record<string, unknown>)?.Version as Record<string, unknown>)?.Index;
      const updatedSpec = {
        ...spec,
        TaskTemplate: {
          ...(spec.TaskTemplate as Record<string, unknown> ?? {}),
          ContainerSpec: {
            ...((spec.TaskTemplate as Record<string, unknown>)?.ContainerSpec as Record<string, unknown> ?? {}),
            Image: image,
          },
          ForceUpdate: ((spec.TaskTemplate as Record<string, unknown>)?.ForceUpdate as number ?? 0) + 1,
        },
      };
      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'POST',
          path: this.buildPortainerDockerPath(
            adapter,
            `/services/${encodeURIComponent(serviceId)}/update`,
            environmentId,
          ),
          query: { version: String(version ?? '') },
          bodyJson: updatedSpec,
        }),
      );
    });

    server.registerTool('scale_service', {
      title: 'Scale Docker Swarm Service',
      description:
        'Changes the number of replicas of a running Swarm service.\n'
        + 'Equivalent to `docker service scale <serviceName>=<replicas>`.\n'
        + 'Call list_portainer_services first to get the service ID.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        serviceId: z.string().describe('Service ID or name from list_portainer_services.'),
        replicas: z.number().int().min(0).describe(
          'Desired number of replicas. Set to 0 to stop all containers without removing the service.',
        ),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
      },
    }, async ({ serviceId, replicas, environmentId }) => {
      const inspectResult = await this.executeJsonRequest(adapter, {
        method: 'GET',
        path: this.buildPortainerDockerPath(
          adapter,
          `/services/${encodeURIComponent(serviceId)}`,
          environmentId,
        ),
      });
      const spec = (inspectResult.body as Record<string, unknown>)?.Spec as Record<string, unknown> ?? {};
      const version = ((inspectResult.body as Record<string, unknown>)?.Version as Record<string, unknown>)?.Index;
      const updatedSpec = {
        ...spec,
        Mode: { Replicated: { Replicas: replicas } },
      };
      return this.asToolResult(
        await this.executeJsonRequest(adapter, {
          method: 'POST',
          path: this.buildPortainerDockerPath(
            adapter,
            `/services/${encodeURIComponent(serviceId)}/update`,
            environmentId,
          ),
          query: { version: String(version ?? '') },
          bodyJson: updatedSpec,
        }),
      );
    });

    server.registerTool('remove_service', {
      title: 'Remove a Docker Swarm Service',
      description:
        'Removes a Swarm service and stops all its containers.\n'
        + 'Equivalent to `docker service rm <serviceName>`.\n'
        + 'CAUTION: All running containers for this service will be stopped. Confirm with the user first.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        serviceId: z.string().describe('Service ID or name from list_portainer_services.'),
        environmentId: z.string().optional().describe(
          'Portainer environment (endpoint) ID. Leave empty to use the adapter default.',
        ),
      },
    }, async ({ serviceId, environmentId }) => this.asToolResult(
      await this.executeJsonRequest(adapter, {
        method: 'DELETE',
        path: this.buildPortainerDockerPath(
          adapter,
          `/services/${encodeURIComponent(serviceId)}`,
          environmentId,
        ),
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
    const settings = this.normalizeObjectMap(adapter.settingsJson);

    return {
      id: adapter.id,
      name: adapter.name,
      kind: adapter.kind,
      status: adapter.status,
      baseUrl: this.resolveAdapterBaseUrl(adapter, settings),
      storedBaseUrl: adapter.baseUrl,
      schemaUrl: adapter.schemaUrl,
      authType: adapter.authType,
      readOnly: adapter.readOnly,
      headers: this.normalizeHeaderMap(adapter.headersJson),
      settings,
      notes: adapter.notes,
    };
  }

  private asToolResult(payload: Record<string, unknown>) {
    const status = typeof payload.status === 'number' ? payload.status : null;
    const ok = typeof payload.ok === 'boolean' ? payload.ok : null;
    const isError = ok === false || (status !== null && status >= 400);

    return {
      isError,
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

    // Use a long timeout for deploy/pull operations; 5 min default so the API side
    // never hangs indefinitely waiting for Portainer to pull images.
    const requestTimeoutMs = 300_000;

    return await new Promise((resolve, reject) => {
      const req = transport.request(url, {
        method: input.method,
        headers: input.headers,
        timeout: requestTimeoutMs,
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
      req.on('timeout', () => {
        req.destroy(new Error(`HTTP request timed out after ${requestTimeoutMs}ms: ${url.toString()}`));
      });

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
    const settings = this.normalizeObjectMap(adapter.settingsJson);
    const headers: HeaderMap = {
      ...this.normalizeHeaderMap(adapter.headersJson),
      ...this.buildAdapterAuthHeaders(adapter, settings),
      ...(inputHeaders ?? {}),
    };

    if (bodyJson !== undefined && !headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }

    if (bodyText !== undefined && !headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'text/plain; charset=utf-8';
    }

    return Object.fromEntries(
      Object.entries(headers).filter(([key, value]) => key.trim() && typeof value === 'string' && value.trim()),
    );
  }

  private buildAdapterAuthHeaders(adapter: McpAdapter, settings: StringMap): HeaderMap {
    if (adapter.kind === 'portainer') {
      const authMode = String(settings.portainerAuthMode || '').trim().toLowerCase();
      const apiKey = String(settings.portainerApiKey || '').trim();
      const bearerToken = String(settings.portainerBearerToken || '').trim();

      if (authMode === 'x-api-key' && apiKey) {
        return {
          'Authorization': '',
          'authorization': '',
          'X-API-Key': apiKey,
        };
      }

      if (authMode === 'bearer' && bearerToken) {
        return {
          'X-API-Key': '',
          'x-api-key': '',
          'Authorization': bearerToken.startsWith('Bearer ') ? bearerToken : `Bearer ${bearerToken}`,
        };
      }
    }

    if (adapter.authType === 'bearer') {
      const token = String(settings.apiKey || settings.bearerToken || '').trim();
      if (token) {
        return {
          Authorization: token.startsWith('Bearer ') ? token : `Bearer ${token}`,
        };
      }
    }

    if (adapter.authType === 'api-key') {
      const apiKey = String(settings.apiKey || '').trim();
      const headerName = String(settings.apiKeyHeader || 'X-API-Key').trim();
      if (apiKey && headerName) {
        return {
          [headerName]: apiKey,
        };
      }
    }

    return {};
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

  private applyPortainerTemplateVariables(
    content: string,
    variables?: Record<string, string>,
  ) {
    let resolved = String(content || '');
    const entries = Object.entries(variables || {});

    for (const [name, value] of entries) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const patterns = [
        new RegExp(`{{\\s*${escaped}\\s*}}`, 'g'),
        new RegExp(`\\[\\[\\s*${escaped}\\s*\\]\\]`, 'g'),
      ];
      for (const pattern of patterns) {
        resolved = resolved.replace(pattern, String(value));
      }
    }

    return resolved;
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
