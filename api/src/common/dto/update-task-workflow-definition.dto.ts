import { IsObject, IsOptional, IsString, Length } from 'class-validator';

export class UpdateTaskWorkflowDefinitionDto {
  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(2, 120)
  slug?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsObject()
  graphJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  topLevelStateMapJson?: Record<string, unknown>;
}
