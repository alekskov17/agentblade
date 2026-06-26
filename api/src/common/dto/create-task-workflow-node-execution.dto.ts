import { IsObject, IsOptional, IsString, Length } from 'class-validator';

export class CreateTaskWorkflowNodeExecutionDto {
  @IsString()
  nodeKey!: string;

  @IsString()
  nodeType!: string;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  status?: string;

  @IsOptional()
  @IsObject()
  inputJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  outputJson?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  selectedEdgeKey?: string;
}
