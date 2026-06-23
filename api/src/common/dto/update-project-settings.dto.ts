import { IsOptional, IsString, Length } from 'class-validator';

export class UpdateProjectSettingsDto {
  @IsOptional()
  @IsString()
  @Length(2, 120)
  defaultModel?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  apiProvider?: string;

  @IsOptional()
  @IsString()
  @Length(0, 400)
  apiKey?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  userProfileId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 20000)
  mcpServersJsonText?: string;
}
