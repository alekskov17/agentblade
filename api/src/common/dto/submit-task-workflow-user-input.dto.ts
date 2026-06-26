import { IsOptional, IsString, Length } from 'class-validator';

export class SubmitTaskWorkflowUserInputDto {
  @IsString()
  @Length(1, 20000)
  contentText!: string;

  @IsOptional()
  @IsString()
  expectedAction?: string;
}
