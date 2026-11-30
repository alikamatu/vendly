import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { NotificationService } from './notification.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/guards/roles.decorator';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString as IsString,
  MaxLength,
} from 'class-validator';

class BroadcastDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsString()
  @MaxLength(2000)
  body!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  link?: string;

  @IsOptional()
  @IsIn(['USER', 'SELLER', 'ADMIN'])
  role?: 'USER' | 'SELLER' | 'ADMIN';
}

class UpdateNotificationDto {
  @IsOptional()
  @IsBoolean()
  archived?: boolean;

  @IsOptional()
  @IsBoolean()
  saved?: boolean;

  @IsOptional()
  @IsBoolean()
  is_read?: boolean;
}

class DirectDto {
  @IsString()
  userId!: string;

  @IsString()
  @MaxLength(200)
  title!: string;

  @IsString()
  @MaxLength(2000)
  body!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  link?: string;
}

@Controller('admin/notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminNotificationController {
  constructor(private readonly service: NotificationService) {}

  @Get('stats')
  stats() {
    return this.service.adminStats();
  }

  @Get()
  list(
    @Query('cursor') cursor?: string,
    @Query('take') takeRaw?: string,
    @Query('limit') limitRaw?: string,
    @Query('userId') userId?: string,
    @Query('view') view?: string,
  ) {
    const parsed = Number(limitRaw || takeRaw || 50);
    const take = Number.isFinite(parsed) ? parsed : 50;
    const folder =
      view === 'archived' || view === 'saved' || view === 'inbox'
        ? view
        : 'inbox';
    return this.service.adminList({ cursor, take, userId, view: folder });
  }

  @Patch('read-all')
  markAllRead() {
    return this.service.adminMarkAllRead();
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateNotificationDto) {
    return this.service.adminUpdate(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.adminDelete(id);
  }

  @Post('broadcast')
  broadcast(@Body() dto: BroadcastDto) {
    return this.service.broadcast(dto);
  }

  @Post('direct')
  direct(@Body() dto: DirectDto) {
    return this.service.create({
      userId: dto.userId,
      type: 'ADMIN_BROADCAST',
      title: dto.title,
      body: dto.body,
      link: dto.link,
    });
  }
}
