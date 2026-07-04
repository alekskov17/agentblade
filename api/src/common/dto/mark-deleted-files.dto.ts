import { ArrayMinSize, IsArray, IsString } from 'class-validator';

export class MarkDeletedFilesDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  paths!: string[];
}
