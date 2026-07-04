import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ExternalRagApiKeyGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers?: Record<string, string | string[] | undefined>;
      params?: Record<string, string | undefined>;
      route?: { path?: string };
    }>();
    const routePath = String(request.route?.path || '');

    if (routePath.includes('external/projects/upsert')) {
      return this.validateBootstrapKey(request.headers);
    }

    const projectId = String(request.params?.projectId || '').trim();
    if (!projectId) {
      throw new BadRequestException('projectId route param is required');
    }

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { projectMemory: { select: { profileJson: true } } },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }

    const profile = (project.projectMemory?.profileJson ?? {}) as Record<string, unknown>;
    const external = this.asRecord(profile.externalRagProject);
    const keyHash = String(external.projectApiKeyHash || '').trim();
    if (!keyHash) {
      throw new UnauthorizedException('Project API key is not configured');
    }

    const headerName = String(
      process.env.RAG_EXTERNAL_PROJECT_API_KEY_HEADER || 'x-rag-project-key',
    )
      .trim()
      .toLowerCase();
    const providedKey = this.readHeader(request.headers, headerName);
    if (!providedKey) {
      throw new UnauthorizedException(`Missing ${headerName} header`);
    }

    const providedHash = this.sha256(providedKey.trim());
    const expected = Buffer.from(keyHash, 'hex');
    const actual = Buffer.from(providedHash, 'hex');
    const sameLength = expected.length === actual.length;
    if (!sameLength || !timingSafeEqual(expected, actual)) {
      throw new UnauthorizedException(`Invalid ${headerName} header`);
    }

    return true;
  }

  private validateBootstrapKey(
    headers?: Record<string, string | string[] | undefined>,
  ): boolean {
    const configuredKey = String(process.env.RAG_EXTERNAL_API_KEY || '').trim();
    if (!configuredKey) {
      return true;
    }
    const headerName = String(process.env.RAG_EXTERNAL_API_KEY_HEADER || 'x-rag-api-key')
      .trim()
      .toLowerCase();
    const providedKey = this.readHeader(headers, headerName);

    if (typeof providedKey !== 'string' || providedKey.trim() !== configuredKey) {
      throw new UnauthorizedException(`Missing or invalid ${headerName} header`);
    }

    return true;
  }

  private readHeader(
    headers: Record<string, string | string[] | undefined> | undefined,
    name: string,
  ): string | undefined {
    const rawHeader = headers?.[name];
    return Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  }

  private sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  }
}
