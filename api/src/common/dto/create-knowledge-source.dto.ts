import { IsIn, IsOptional, IsString, Length } from 'class-validator';

export class CreateKnowledgeSourceDto {
  @IsString()
  projectId!: string;

  @IsString()
  @Length(1, 500)
  rootPath!: string;

  @IsOptional()
  @IsString()
  @IsIn(['workspace', 'git', 'manual', 'ide'])
  kind?: string;
}
