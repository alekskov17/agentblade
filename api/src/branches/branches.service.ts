import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateBranchDto } from '../common/dto/create-branch.dto';
import { UpdateBranchDto } from '../common/dto/update-branch.dto';
import { ChatsService } from '../chats/chats.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chatsService: ChatsService,
  ) {}

  list(chatId?: string) {
    return this.prisma.branch.findMany({
      where: chatId ? { chatId } : undefined,
      orderBy: { updatedAt: 'desc' },
    });
  }

  async create(input: CreateBranchDto) {
    await this.chatsService.getOrThrow(input.chatId);

    return this.prisma.branch.create({
      data: {
        chatId: input.chatId,
        title: input.title,
        parentBranchId: input.parentBranchId ?? null,
        forkCheckpointId: input.forkCheckpointId ?? null,
        status: 'active',
        shortTermSummary: '',
        workingMemoryGoal: '',
        workingMemoryCurrentTask: '',
        workingMemoryConstraintsJson: [],
        workingMemoryDecisionsJson: [],
        workingMemoryFactsJson: {},
        workingMemoryNotesJson: [],
        messageCount: 0,
      },
    });
  }

  async getOrThrow(id: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { id },
    });

    if (!branch) {
      throw new NotFoundException(`Branch ${id} not found`);
    }

    return branch;
  }

  async remove(id: string) {
    await this.getOrThrow(id);
    await this.prisma.branch.delete({ where: { id } });
    return { deleted: true, id };
  }

  async update(id: string, input: UpdateBranchDto) {
    await this.getOrThrow(id);

    return this.prisma.branch.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.workingMemoryGoal !== undefined ? { workingMemoryGoal: input.workingMemoryGoal } : {}),
        ...(input.workingMemoryCurrentTask !== undefined
          ? { workingMemoryCurrentTask: input.workingMemoryCurrentTask }
          : {}),
        ...(input.workingMemoryConstraintsJson !== undefined
          ? { workingMemoryConstraintsJson: input.workingMemoryConstraintsJson as Prisma.InputJsonValue }
          : {}),
        ...(input.workingMemoryDecisionsJson !== undefined
          ? { workingMemoryDecisionsJson: input.workingMemoryDecisionsJson as Prisma.InputJsonValue }
          : {}),
        ...(input.workingMemoryFactsJson !== undefined
          ? { workingMemoryFactsJson: input.workingMemoryFactsJson as Prisma.InputJsonValue }
          : {}),
        ...(input.workingMemoryNotesJson !== undefined
          ? { workingMemoryNotesJson: input.workingMemoryNotesJson as Prisma.InputJsonValue }
          : {}),
        ...(input.shortTermSummary !== undefined ? { shortTermSummary: input.shortTermSummary } : {}),
      },
    });
  }
}
