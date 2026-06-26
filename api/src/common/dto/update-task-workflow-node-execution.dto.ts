import { IsObject, IsOptional, IsString, Length } from 'class-validator';

export class UpdateTaskWorkflowNodeExecutionDto {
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

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  errorText?: string;
}
