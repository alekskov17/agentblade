import { IsOptional, IsString } from 'class-validator';

export class UpdateRunStatusDto {
  @IsString()
  status!: string;

  @IsOptional()
  @IsString()
  errorText?: string;
}
