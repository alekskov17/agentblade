import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';

export class IngestChunkDto {
  @IsString()
  type!: string;

  @IsOptional()
  @IsString()
  symbolName?: string | null;

  @IsInt()
  startLine!: number;

  @IsInt()
  endLine!: number;

  @IsString()
  content!: string;

  @IsString()
  contentHash!: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsNumber({}, { each: true })
  embedding!: number[];
}

export class IngestIndexedFileDto {
  @IsString()
  @Length(1, 2000)
  path!: string;

  @IsString()
  language!: string;

  @IsString()
  contentHash!: string;

  @IsString()
  embeddingModel!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => IngestChunkDto)
  chunks!: IngestChunkDto[];
}
