import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class RagSearchDto {
  @IsString()
  projectId!: string;

  @IsString()
  @Length(1, 2000)
  query!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}
