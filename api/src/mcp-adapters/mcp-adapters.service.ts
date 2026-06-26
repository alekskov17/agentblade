import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateMcpAdapterDto } from '../common/dto/create-mcp-adapter.dto';
import { UpdateMcpAdapterDto } from '../common/dto/update-mcp-adapter.dto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class McpAdaptersService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    return await this.prisma.mcpAdapter.findMany({
      orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
    });
  }

  async create(input: CreateMcpAdapterDto) {
    const name = String(input.name || '').trim();
    const kind = String(input.kind || '').trim();
    if (!name || !kind) {
      throw new BadRequestException('Adapter name and kind are required');
    }

    return await this.prisma.mcpAdapter.create({
      data: {
        name,
        kind,
        status: String(input.status || 'draft').trim() || 'draft',
        baseUrl: String(input.baseUrl || '').trim(),
        schemaUrl: String(input.schemaUrl || '').trim(),
        authType: String(input.authType || 'none').trim() || 'none',
        headersJson: (input.headersJson ?? {}) as Prisma.InputJsonValue,
        settingsJson: (input.settingsJson ?? {}) as Prisma.InputJsonValue,
        readOnly: input.readOnly !== false,
        notes: String(input.notes || '').trim(),
      },
    });
  }

  async update(id: string, input: UpdateMcpAdapterDto) {
    await this.ensureExists(id);

    const data: Prisma.McpAdapterUpdateInput = {};

    if (input.name !== undefined) {
      const name = String(input.name || '').trim();
      if (!name) {
        throw new BadRequestException('Adapter name cannot be empty');
      }
      data.name = name;
    }

    if (input.kind !== undefined) {
      const kind = String(input.kind || '').trim();
      if (!kind) {
        throw new BadRequestException('Adapter kind cannot be empty');
      }
      data.kind = kind;
    }

    if (input.status !== undefined) {
      data.status = String(input.status || '').trim() || 'draft';
    }

    if (input.baseUrl !== undefined) {
      data.baseUrl = String(input.baseUrl || '').trim();
    }

    if (input.schemaUrl !== undefined) {
      data.schemaUrl = String(input.schemaUrl || '').trim();
    }

    if (input.authType !== undefined) {
      data.authType = String(input.authType || '').trim() || 'none';
    }

    if (input.headersJson !== undefined) {
      data.headersJson = input.headersJson as Prisma.InputJsonValue;
    }

    if (input.settingsJson !== undefined) {
      data.settingsJson = input.settingsJson as Prisma.InputJsonValue;
    }

    if (input.readOnly !== undefined) {
      data.readOnly = input.readOnly;
    }

    if (input.notes !== undefined) {
      data.notes = String(input.notes || '').trim();
    }

    return await this.prisma.mcpAdapter.update({
      where: { id },
      data,
    });
  }

  async remove(id: string) {
    await this.ensureExists(id);
    return await this.prisma.mcpAdapter.delete({
      where: { id },
    });
  }

  async getByIdOrThrow(id: string) {
    const adapter = await this.prisma.mcpAdapter.findUnique({
      where: { id },
    });

    if (!adapter) {
      throw new NotFoundException(`MCP adapter ${id} not found`);
    }

    return adapter;
  }

  private async ensureExists(id: string) {
    await this.getByIdOrThrow(id);
  }
}
