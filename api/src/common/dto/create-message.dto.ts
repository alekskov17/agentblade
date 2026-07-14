import { IsInt, IsObject, IsOptional, IsString, Length, Min } from 'class-validator';

export class CreateMessageDto {
  @IsString()
  branchId!: string;

  @IsOptional()
  @IsString()
  runId?: string;

  @IsString()
  role!: string;

  @IsOptional()
  @IsString()
  kind?: string;

  @IsString()
  @Length(1, 20000)
  contentText!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  tokenCountEstimate?: number;

  @IsOptional()
  @IsObject()
  metadataJson?: Record<string, unknown>;
}
