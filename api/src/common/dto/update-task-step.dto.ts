import { IsOptional, IsString, Length } from 'class-validator';

export class UpdateTaskStepDto {
  @IsOptional()
  @IsString()
  @Length(2, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsString()
  stage?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  expectedAction?: string;

  @IsOptional()
  @IsString()
  outputText?: string;
}
