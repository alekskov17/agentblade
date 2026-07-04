import { IsOptional, IsString, Length, Matches } from 'class-validator';

export class UpdateRagProjectMetadataDto {
  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  @Length(2, 80)
  slug?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsString()
  @Length(1, 80)
  provider?: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  externalProjectId?: string;

  @IsOptional()
  @IsString()
  @Length(1, 500)
  rootPath?: string;
}
