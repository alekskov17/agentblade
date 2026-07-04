import { IsString, Length } from 'class-validator';

export class UpdateExternalRagProjectKeyDto {
  @IsString()
  @Length(8, 200)
  projectApiKey!: string;
}
