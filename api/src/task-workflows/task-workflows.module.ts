import { Module } from '@nestjs/common';
import { MessagesModule } from '../messages/messages.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ProjectsModule } from '../projects/projects.module';
import { RunsModule } from '../runs/runs.module';
import { TasksModule } from '../tasks/tasks.module';
import { TaskWorkflowsController } from './task-workflows.controller';
import { TaskWorkflowsService } from './task-workflows.service';

@Module({
  imports: [PrismaModule, ProjectsModule, TasksModule, MessagesModule, RunsModule],
  controllers: [TaskWorkflowsController],
  providers: [TaskWorkflowsService],
  exports: [TaskWorkflowsService],
})
export class TaskWorkflowsModule {}
