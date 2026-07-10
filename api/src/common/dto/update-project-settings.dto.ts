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
  @Length(0, 500)
  apiBaseUrl?: string;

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

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  ragSimilarityThresholdEnabled?: boolean;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  ragHeuristicEnabled?: boolean;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  ragRerankerEnabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  ragRerankerTopN?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  ragRerankerMinScore?: number;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  ragRerankerProvider?: string;

  @IsOptional()
  @IsString()
  @Length(0, 160)
  ragRerankerModel?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  ragRerankerBaseUrl?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1000)
  @Max(120000)
  ragRerankerTimeoutMs?: number;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  ragAlwaysUseForChat?: boolean;
}
