import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CreateUserProfileDto } from '../common/dto/create-user-profile.dto';
import { UpdateUserProfileDto } from '../common/dto/update-user-profile.dto';
import { UserProfilesService } from './user-profiles.service';

@Controller('user-profiles')
export class UserProfilesController {
  constructor(private readonly userProfilesService: UserProfilesService) {}

  @Get()
  async list() {
    return {
      items: await this.userProfilesService.list(),
    };
  }

  @Post()
  async create(@Body() body: CreateUserProfileDto) {
    return await this.userProfilesService.create(body);
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    return await this.userProfilesService.getOrThrow(id);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() body: UpdateUserProfileDto) {
    return await this.userProfilesService.update(id, body);
  }
}
