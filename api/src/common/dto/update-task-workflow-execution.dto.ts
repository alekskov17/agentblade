import { IsObject, IsOptional, IsString, Length } from 'class-validator';

export class UpdateTaskWorkflowExecutionDto {
  @IsOptional()
  @IsString()
  @Length(0, 40)
  status?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  currentNodeKey?: string;

  @IsOptional()
  @IsString()
  @Length(0, 240)
  waitingReason?: string;

  @IsOptional()
  @IsObject()
  stateJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  resultJson?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  errorText?: string;
}
