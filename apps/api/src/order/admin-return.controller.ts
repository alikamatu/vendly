import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AdminReturnService } from './admin-return.service';
import { actorFromReq } from '../audit/audit-log.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/guards/roles.decorator';

@Controller('admin/returns')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminReturnController {
  constructor(private readonly adminReturnService: AdminReturnService) {}

  @Get()
  async list(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminReturnService.list({ status, search, page, limit });
  }

  @Get(':id')
  async getById(@Param('id') id: string) {
    return this.adminReturnService.getById(id);
  }

  @Patch(':id')
  async updateStatus(
    @Param('id') id: string,
    @Body()
    body: {
      status: string;
      admin_note?: string;
      admin_notes?: string;
    },
    @Req() req: any,
  ) {
    return this.adminReturnService.updateStatus(id, body, actorFromReq(req));
  }

  @Post(':id/refund')
  async refund(
    @Param('id') id: string,
    @Body()
    body: {
      amount?: number;
      reason?: string;
      admin_note?: string;
      admin_notes?: string;
    },
    @Req() req: any,
  ) {
    return this.adminReturnService.refund(id, body || {}, actorFromReq(req));
  }
}
