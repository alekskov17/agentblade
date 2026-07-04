export type McpTransportType = 'stdio' | 'streamable_http' | 'sse';

export type ProjectMcpServerConfig = {
  name: string;
  transport: McpTransportType;
  enabled: boolean;
  allowWriteTools: boolean;
  timeoutMs: number;
  sourceType?: 'manual' | 'adapter' | 'system';
  sourceAdapterId?: string;
  sourceAdapterName?: string;
  command?: string;
  args?: string[];
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  env?: Record<string, string>;
  contextHint?: string;
};

const ALLOWED_TRANSPORTS = new Set<McpTransportType>([
  'stdio',
  'streamable_http',
  'sse',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeStringMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const entries = Object.entries(value)
    .filter(([key, entryValue]) => key.trim() && typeof entryValue === 'string')
    .map(([key, entryValue]) => [key.trim(), String(entryValue).trim()] as const)
    .filter(([key, entryValue]) => key && entryValue);

  return entries.length ? Object.fromEntries(entries) : undefined;
}

function normalizeStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const items = value
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);

  return items.length ? items : undefined;
}

function normalizePositiveInteger(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.min(Math.trunc(value), 120000);
  }

  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseInt(value.trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(parsed, 120000);
    }
  }

  return fallback;
}

export function normalizeProjectMcpServers(input: unknown): ProjectMcpServerConfig[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const names = new Set<string>();

  return input.flatMap((rawItem) => {
    if (!isRecord(rawItem)) {
      return [];
    }

    const name = String(rawItem.name || '').trim();
    const transport = String(rawItem.transport || '').trim() as McpTransportType;
    const enabled = rawItem.enabled !== false;
    const allowWriteTools = rawItem.allowWriteTools === true;
    const timeoutMs = normalizePositiveInteger(rawItem.timeoutMs, 10000);
    const command = typeof rawItem.command === 'string' ? rawItem.command.trim() : '';
    const cwd = typeof rawItem.cwd === 'string' ? rawItem.cwd.trim() : '';
    const url = typeof rawItem.url === 'string' ? rawItem.url.trim() : '';
    const args = normalizeStringArray(rawItem.args);
    const headers = normalizeStringMap(rawItem.headers);
    const env = normalizeStringMap(rawItem.env);

    if (!name || names.has(name.toLowerCase()) || !ALLOWED_TRANSPORTS.has(transport)) {
      return [];
    }

    if (transport === 'stdio' && !command) {
      return [];
    }

    if ((transport === 'streamable_http' || transport === 'sse') && !url) {
      return [];
    }

    names.add(name.toLowerCase());

    return [{
      name,
      transport,
      enabled,
      allowWriteTools,
      timeoutMs,
      ...(rawItem.sourceType === 'adapter' || rawItem.sourceType === 'manual'
        ? { sourceType: rawItem.sourceType }
        : {}),
      ...(typeof rawItem.sourceAdapterId === 'string' && rawItem.sourceAdapterId.trim()
        ? { sourceAdapterId: rawItem.sourceAdapterId.trim() }
        : {}),
      ...(typeof rawItem.sourceAdapterName === 'string' && rawItem.sourceAdapterName.trim()
        ? { sourceAdapterName: rawItem.sourceAdapterName.trim() }
        : {}),
      ...(command ? { command } : {}),
      ...(args ? { args } : {}),
      ...(cwd ? { cwd } : {}),
      ...(url ? { url } : {}),
      ...(headers ? { headers } : {}),
      ...(env ? { env } : {}),
      ...(typeof rawItem.contextHint === 'string' && rawItem.contextHint.trim()
        ? { contextHint: rawItem.contextHint.trim() }
        : {}),
    }];
  });
}
