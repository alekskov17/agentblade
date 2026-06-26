import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateChatDto } from '../common/dto/create-chat.dto';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';

@Injectable()
export class ChatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
  ) {}

  list(projectId?: string) {
    return this.prisma.chat.findMany({
      where: projectId ? { projectId } : undefined,
      include: {
        branches: true,
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async create(input: CreateChatDto) {
    await this.projectsService.exists(input.projectId);

    return this.prisma.chat.create({
      data: {
        projectId: input.projectId,
        title: input.title,
        status: 'active',
      },
    });
  }

  async remove(id: string) {
    await this.getOrThrow(id);
    await this.prisma.chat.delete({ where: { id } });
    return { deleted: true, id };
  }

  async getOrThrow(id: string) {
    const chat = await this.prisma.chat.findUnique({
      where: { id },
      include: {
        branches: true,
      },
    });

    if (!chat) {
      throw new NotFoundException(`Chat ${id} not found`);
    }

    return chat;
  }
}
