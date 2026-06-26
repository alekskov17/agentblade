import { IsBoolean, IsObject, IsOptional, IsString } from 'class-validator';

export class UpdateMcpAdapterDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  kind?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  baseUrl?: string;

  @IsOptional()
  @IsString()
  schemaUrl?: string;

  @IsOptional()
  @IsString()
  authType?: string;

  @IsOptional()
  @IsObject()
  headersJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  settingsJson?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  readOnly?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;
}
