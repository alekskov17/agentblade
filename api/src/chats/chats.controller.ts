import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { CreateChatDto } from '../common/dto/create-chat.dto';
import { ChatsService } from './chats.service';

@Controller('chats')
export class ChatsController {
  constructor(private readonly chatsService: ChatsService) {}

  @Get()
  async list(@Query('projectId') projectId?: string) {
    return {
      items: await this.chatsService.list(projectId),
    };
  }

  @Post()
  async create(@Body() body: CreateChatDto) {
    return await this.chatsService.create(body);
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    return await this.chatsService.getOrThrow(id);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return await this.chatsService.remove(id);
  }
}
