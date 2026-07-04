import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';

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

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  ragTopKBefore?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  ragTopKAfter?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(2)
  ragSimilarityThreshold?: number;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  ragPostProcessingEnabled?: boolean;
}
