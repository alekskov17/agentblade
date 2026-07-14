import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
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
import { TaskWorkflowsModule } from './task-workflows/task-workflows.module';
import { McpModule } from './mcp/mcp.module';
import { McpAdaptersModule } from './mcp-adapters/mcp-adapters.module';
import { ScheduledJobsModule } from './scheduled-jobs/scheduled-jobs.module';
import { SummaryModule } from './summary/summary.module';
import { RagModule } from './rag/rag.module';
import { PromptLogsModule } from './prompt-logs/prompt-logs.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';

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
    TaskWorkflowsModule,
    McpModule,
    McpAdaptersModule,
    ScheduledJobsModule,
    SummaryModule,
    RagModule,
    PromptLogsModule,
    AuthModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }],
})
export class AppModule {}
