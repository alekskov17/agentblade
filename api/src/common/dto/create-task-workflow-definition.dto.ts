import { IsObject, IsOptional, IsString, Length } from 'class-validator';

export class CreateTaskWorkflowDefinitionDto {
  @IsString()
  projectId!: string;

  @IsString()
  @Length(2, 120)
  name!: string;

  @IsString()
  @Length(2, 120)
  slug!: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsObject()
  graphJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  topLevelStateMapJson?: Record<string, unknown>;
}
