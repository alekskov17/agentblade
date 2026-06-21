import { Injectable } from '@nestjs/common';
import { CreateMessageDto } from '../common/dto/create-message.dto';
import { BranchesService } from '../branches/branches.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly branchesService: BranchesService,
  ) {}

  list(branchId?: string) {
    return this.prisma.message.findMany({
      where: branchId ? { branchId } : undefined,
      orderBy: [{ branchId: 'asc' }, { seqNo: 'asc' }],
    });
  }

  async create(input: CreateMessageDto) {
    await this.branchesService.getOrThrow(input.branchId);

    const aggregate = await this.prisma.message.aggregate({
      where: { branchId: input.branchId },
      _max: { seqNo: true },
    });

    const nextSeqNo = (aggregate._max.seqNo ?? 0) + 1;
    const now = new Date();

    const message = await this.prisma.message.create({
      data: {
        branchId: input.branchId,
        runId: input.runId ?? null,
        role: input.role,
        kind: input.kind ?? 'message',
        contentText: input.contentText,
        seqNo: nextSeqNo,
        tokenCountEstimate: input.tokenCountEstimate ?? null,
        metadataJson: {},
      },
    });

    await this.prisma.branch.update({
      where: { id: input.branchId },
      data: {
        messageCount: nextSeqNo,
        lastMessageAt: now,
      },
    });

    return message;
  }

  async remove(id: string) {
    const message = await this.prisma.message.findUniqueOrThrow({
      where: { id },
      select: { id: true, branchId: true },
    });

    await this.prisma.message.delete({
      where: { id },
    });

    const aggregate = await this.prisma.message.aggregate({
      where: { branchId: message.branchId },
      _max: { seqNo: true },
    });

    await this.prisma.branch.update({
      where: { id: message.branchId },
      data: {
        messageCount: aggregate._max.seqNo ?? 0,
      },
    });

    return {
      ok: true,
      id,
    };
  }
}
