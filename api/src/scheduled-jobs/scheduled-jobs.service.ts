import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type ScheduleJson =
  | { type: 'cron'; cron: string }
  | { type: 'interval'; intervalMs: number }
  | { type: 'once'; runAt: string };

export type TargetJson = {
  type: 'run';
  prompt: string;
  chatId?: string;
  branchId?: string;
  taskId?: string;
  systemPromptSnapshot?: string;
};

export interface CreateScheduledJobInput {
  projectId: string;
  name: string;
  description?: string;
  kind?: string;
  scheduleJson: ScheduleJson;
  targetJson: TargetJson;
  timezone?: string;
  maxFailures?: number;
}

export interface UpdateScheduledJobInput {
  name?: string;
  description?: string;
  status?: string;
  scheduleJson?: ScheduleJson;
  targetJson?: TargetJson;
  timezone?: string;
  maxFailures?: number;
  failureCount?: number;
}

@Injectable()
export class ScheduledJobsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(projectId: string) {
    return await this.prisma.scheduledJob.findMany({
      where: { projectId },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async getOrThrow(id: string) {
    const job = await this.prisma.scheduledJob.findUnique({ where: { id } });
    if (!job) throw new NotFoundException(`ScheduledJob ${id} not found`);
    return job;
  }

  async create(input: CreateScheduledJobInput) {
    const name = String(input.name || '').trim();
    const kind = String(input.kind || 'agent-run').trim();
    if (!name) throw new BadRequestException('name is required');

    this.validateScheduleJson(input.scheduleJson);
    this.validateTargetJson(input.targetJson);

    const nextRunAt = this.computeNextRunAt(input.scheduleJson, input.timezone || 'UTC');

    return await this.prisma.scheduledJob.create({
      data: {
        projectId: input.projectId,
        name,
        kind,
        description: String(input.description || '').trim(),
        status: 'active',
        scheduleJson: input.scheduleJson as any,
        targetJson: input.targetJson as any,
        timezone: String(input.timezone || 'UTC').trim() || 'UTC',
        maxFailures: typeof input.maxFailures === 'number' ? input.maxFailures : 3,
        nextRunAt,
      },
    });
  }

  async update(id: string, input: UpdateScheduledJobInput) {
    await this.getOrThrow(id);

    if (input.scheduleJson) this.validateScheduleJson(input.scheduleJson);
    if (input.targetJson) this.validateTargetJson(input.targetJson);

    const data: Record<string, any> = {};
    if (input.name !== undefined) data.name = String(input.name).trim();
    if (input.description !== undefined) data.description = String(input.description).trim();
    if (input.status !== undefined) data.status = String(input.status).trim();
    if (input.scheduleJson !== undefined) {
      data.scheduleJson = input.scheduleJson;
      data.nextRunAt = this.computeNextRunAt(input.scheduleJson, input.timezone);
    }
    if (input.targetJson !== undefined) data.targetJson = input.targetJson;
    if (input.timezone !== undefined) data.timezone = String(input.timezone).trim();
    if (input.maxFailures !== undefined) data.maxFailures = input.maxFailures;
    if (input.failureCount !== undefined) data.failureCount = input.failureCount;

    return await this.prisma.scheduledJob.update({ where: { id }, data });
  }

  async listDue() {
    const now = new Date();
    return this.prisma.scheduledJob.findMany({
      where: {
        status: 'active',
        nextRunAt: { lte: now },
        lockedAt: null,
      },
      take: 20,
      orderBy: { nextRunAt: 'asc' },
    });
  }

  async markFired(id: string, lastRunId: string) {
    const job = await this.getOrThrow(id);
    const schedule = job.scheduleJson as unknown as ScheduleJson;
    const nextRunAt = schedule.type === 'interval'
      ? new Date(Date.now() + schedule.intervalMs)
      : null;
    return this.prisma.scheduledJob.update({
      where: { id },
      data: {
        lastRunAt: new Date(),
        lastRunId,
        failureCount: 0,
        lastErrorText: null,
        status: schedule.type === 'once' ? 'completed' : 'active',
        nextRunAt,
      },
    });
  }

  async markFailed(id: string, errorText: string) {
    const job = await this.getOrThrow(id);
    const newFailureCount = (job.failureCount || 0) + 1;
    const maxFailures = job.maxFailures || 3;
    return this.prisma.scheduledJob.update({
      where: { id },
      data: {
        failureCount: newFailureCount,
        lastErrorText: String(errorText).slice(0, 1000),
        status: newFailureCount >= maxFailures ? 'paused' : 'active',
      },
    });
  }

  async remove(id: string) {
    await this.getOrThrow(id);
    await this.prisma.scheduledJob.delete({ where: { id } });
    return { deleted: true };
  }

  private validateScheduleJson(s: unknown) {
    if (!s || typeof s !== 'object') throw new BadRequestException('scheduleJson is required');
    const schedule = s as any;
    if (schedule.type === 'cron' && !schedule.cron) throw new BadRequestException('scheduleJson.cron is required for type=cron');
    if (schedule.type === 'interval' && !schedule.intervalMs) throw new BadRequestException('scheduleJson.intervalMs is required for type=interval');
    if (schedule.type === 'once' && !schedule.runAt) throw new BadRequestException('scheduleJson.runAt is required for type=once');
    if (!['cron', 'interval', 'once'].includes(schedule.type)) throw new BadRequestException('scheduleJson.type must be cron|interval|once');
  }

  private validateTargetJson(t: unknown) {
    if (!t || typeof t !== 'object') throw new BadRequestException('targetJson is required');
    const target = t as any;
    if (target.type !== 'run') throw new BadRequestException('targetJson.type must be run');
    if (!target.prompt) throw new BadRequestException('targetJson.prompt is required');
  }

  private computeNextRunAt(schedule: ScheduleJson, timezone?: string): Date | null {
    if (schedule.type === 'once') {
      return new Date(schedule.runAt);
    }
    if (schedule.type === 'interval') {
      return new Date(Date.now() + schedule.intervalMs);
    }
    // cron: leave to the scheduler to compute
    return null;
  }
}
