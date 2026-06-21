import { IsArray, IsObject, IsOptional } from 'class-validator';

export class UpdateProjectMemoryDto {
  @IsOptional()
  @IsObject()
  profileJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  preferencesJson?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  projectDecisionsJson?: unknown[];

  @IsOptional()
  @IsArray()
  knowledgeJson?: unknown[];
}
