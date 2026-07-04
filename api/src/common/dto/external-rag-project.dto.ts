import { IsOptional, IsString, Length, Matches } from 'class-validator';

export class UpsertExternalRagProjectDto {
  @IsString()
  @Length(1, 200)
  externalProjectId!: string;

  @IsOptional()
  @IsString()
  @Length(1, 80)
  provider?: string;

  @IsString()
  @Length(2, 120)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsString()
  @Length(1, 500)
  rootPath?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  slug?: string;

  @IsOptional()
  @IsString()
  @Length(8, 200)
  projectApiKey?: string;
}
