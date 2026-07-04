import { IsArray, IsBoolean, IsInt, IsObject, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class GenerateTaskWorkflowDto {
  @IsOptional()
  @IsString()
  projectId?: string;

  @IsString()
  @Length(10, 8000)
  taskText!: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  workflowName?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  workflowSlug?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsString()
  @Length(0, 32)
  mode?: string;

  @IsOptional()
  @IsInt()
  @Min(4)
  @Max(20)
  maxNodes?: number;

  @IsOptional()
  @IsBoolean()
  requireUserApproval?: boolean;

  @IsOptional()
  @IsBoolean()
  requireValidationBeforeFinish?: boolean;

  @IsOptional()
  @IsArray()
  allowedNodeTypes?: string[];

  @IsOptional()
  @IsObject()
  generationContext?: Record<string, unknown>;
}
