import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateUserProfileDto } from '../common/dto/create-user-profile.dto';
import { UpdateUserProfileDto } from '../common/dto/update-user-profile.dto';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class UserProfilesService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.userProfile.findMany({
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
    });
  }

  create(input: CreateUserProfileDto) {
    return this.prisma.userProfile.create({
      data: {
        name: input.name,
        description: input.description ?? '',
        identityJson: (input.identityJson ?? {}) as Prisma.InputJsonValue,
        preferencesJson: (input.preferencesJson ?? {}) as Prisma.InputJsonValue,
        constraintsJson: (input.constraintsJson ?? {}) as Prisma.InputJsonValue,
      },
    });
  }

  async getOrThrow(id: string) {
    const profile = await this.prisma.userProfile.findUnique({
      where: { id },
    });

    if (!profile) {
      throw new NotFoundException(`User profile ${id} not found`);
    }

    return profile;
  }

  async update(id: string, input: UpdateUserProfileDto) {
    await this.getOrThrow(id);

    return this.prisma.userProfile.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.identityJson !== undefined
          ? { identityJson: input.identityJson as Prisma.InputJsonValue }
          : {}),
        ...(input.preferencesJson !== undefined
          ? { preferencesJson: input.preferencesJson as Prisma.InputJsonValue }
          : {}),
        ...(input.constraintsJson !== undefined
          ? { constraintsJson: input.constraintsJson as Prisma.InputJsonValue }
          : {}),
      },
    });
  }
}
