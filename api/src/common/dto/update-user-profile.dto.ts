import { IsObject, IsOptional, IsString, Length } from 'class-validator';

export class UpdateUserProfileDto {
  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(0, 400)
  description?: string;

  @IsOptional()
  @IsObject()
  identityJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  preferencesJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  constraintsJson?: Record<string, unknown>;
}
