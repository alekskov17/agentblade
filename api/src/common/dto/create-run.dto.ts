import { IsOptional, IsString } from 'class-validator';

export class CreateRunDto {
  @IsString()
  projectId!: string;

  @IsString()
  chatId!: string;

  @IsString()
  branchId!: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  runMode?: string;
}
