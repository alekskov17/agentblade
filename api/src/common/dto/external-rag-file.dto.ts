import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  Max,
  Min,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';

export class ExternalRagFileDto {
  @IsString()
  @Length(1, 2000)
  path!: string;

  @IsString()
  content!: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  language?: string;
}

export class ExternalRagFileBatchDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ExternalRagFileDto)
  files!: ExternalRagFileDto[];
}

export class ExternalRagProjectSearchDto {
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
  @Min(0)
  @Max(2)
  similarityThreshold?: number;
}
