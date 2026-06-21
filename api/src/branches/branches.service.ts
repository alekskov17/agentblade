import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateBranchDto } from '../common/dto/create-branch.dto';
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
}
