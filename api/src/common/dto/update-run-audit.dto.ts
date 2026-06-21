import { IsOptional, IsString, Length } from 'class-validator';

export class UpdateRunAuditDto {
  @IsOptional()
  @IsString()
  @Length(0, 4000)
  taskStateAuditText?: string;

  @IsOptional()
  @IsString()
  @Length(0, 4000)
  taskStepAuditText?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  taskAuditSource?: string;
}
