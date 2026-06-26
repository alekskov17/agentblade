import { IsOptional, IsString } from 'class-validator';

export class AssignProjectTaskWorkflowDto {
  @IsOptional()
  @IsString()
  projectId?: string;
}
