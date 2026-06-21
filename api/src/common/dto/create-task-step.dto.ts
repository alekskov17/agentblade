import { IsOptional, IsString, Length } from 'class-validator';

export class CreateTaskStepDto {
  @IsString()
  taskId!: string;

  @IsString()
  @Length(2, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsString()
  stage!: string;

  @IsOptional()
  @IsString()
  expectedAction?: string;
}
