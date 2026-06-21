import { IsOptional, IsString, Length } from 'class-validator';

export class CreateBranchDto {
  @IsString()
  chatId!: string;

  @IsString()
  @Length(2, 160)
  title!: string;

  @IsOptional()
  @IsString()
  parentBranchId?: string;

  @IsOptional()
  @IsString()
  forkCheckpointId?: string;
}
