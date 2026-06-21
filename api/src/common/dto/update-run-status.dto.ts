import { IsOptional, IsString } from 'class-validator';

export class UpdateRunStatusDto {
  @IsString()
  status!: string;

  @IsOptional()
  @IsString()
  workerPhase?: string;

  @IsOptional()
  @IsString()
  errorText?: string;
}
