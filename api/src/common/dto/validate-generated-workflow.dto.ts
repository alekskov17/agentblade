import { IsObject, IsOptional } from 'class-validator';

export class ValidateGeneratedWorkflowDto {
  @IsObject()
  graphJson!: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  topLevelStateMapJson?: Record<string, unknown>;
}
