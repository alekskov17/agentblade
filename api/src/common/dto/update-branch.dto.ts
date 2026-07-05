import { IsArray, IsObject, IsOptional, IsString, Length } from 'class-validator';

export class UpdateBranchDto {
  @IsOptional()
  @IsString()
  @Length(2, 160)
  title?: string;

  @IsOptional()
  @IsString()
  workingMemoryGoal?: string;

  @IsOptional()
  @IsString()
  workingMemoryCurrentTask?: string;

  @IsOptional()
  @IsArray()
  workingMemoryConstraintsJson?: unknown[];

  @IsOptional()
  @IsArray()
  workingMemoryDecisionsJson?: unknown[];

  @IsOptional()
  @IsObject()
  workingMemoryFactsJson?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  workingMemoryNotesJson?: unknown[];

  @IsOptional()
  @IsString()
  shortTermSummary?: string;
}
