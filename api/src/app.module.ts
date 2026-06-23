import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { QueueModule } from './queue/queue.module';
import { HealthModule } from './health/health.module';
import { ProjectsModule } from './projects/projects.module';
import { ChatsModule } from './chats/chats.module';
import { BranchesModule } from './branches/branches.module';
import { MessagesModule } from './messages/messages.module';
import { RunsModule } from './runs/runs.module';
import { UserProfilesModule } from './user-profiles/user-profiles.module';
import { TasksModule } from './tasks/tasks.module';
import { McpModule } from './mcp/mcp.module';

@Module({
  imports: [
    PrismaModule,
    QueueModule,
    HealthModule,
    ProjectsModule,
    ChatsModule,
    BranchesModule,
    MessagesModule,
    RunsModule,
    UserProfilesModule,
    TasksModule,
    McpModule,
  ],
})
export class AppModule {}
