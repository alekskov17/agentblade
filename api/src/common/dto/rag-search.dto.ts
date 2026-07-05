import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

export class RagSearchDto {
  @IsString()
  projectId!: string;

  @IsOptional()
  @IsString()
  runId?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsOptional()
  @IsString()
  chatId?: string;

  @IsString()
  @Length(1, 2000)
  query!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  topKBefore?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  topKAfter?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(2)
  similarityThreshold?: number;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  similarityThresholdEnabled?: boolean;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  heuristicEnabled?: boolean;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  rerankerEnabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  rerankerTopN?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  rerankerMinScore?: number;
}
