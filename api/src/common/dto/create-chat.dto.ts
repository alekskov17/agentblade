import { IsString, Length } from 'class-validator';

export class CreateChatDto {
  @IsString()
  projectId!: string;

  @IsString()
  @Length(2, 160)
  title!: string;
}
