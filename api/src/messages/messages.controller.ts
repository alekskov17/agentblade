import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { CreateMessageDto } from '../common/dto/create-message.dto';
import { MessagesService } from './messages.service';

@Controller('messages')
export class MessagesController {
  constructor(private readonly messagesService: MessagesService) {}

  @Get()
  async list(@Query('branchId') branchId?: string) {
    return {
      items: await this.messagesService.list(branchId),
    };
  }

  @Post()
  async create(@Body() body: CreateMessageDto) {
    return await this.messagesService.create(body);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return await this.messagesService.remove(id);
  }
}
