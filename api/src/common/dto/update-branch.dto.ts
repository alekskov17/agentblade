import { IsOptional, IsString, Length } from 'class-validator';

export class UpdateBranchDto {
  @IsOptional()
  @IsString()
  @Length(2, 160)
  title?: string;
}
