import {
  Body, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { SubscriptionStatus } from '@prisma/client';
import { AdminService } from './admin.service';
import { PlatformAdminGuard } from '../common/guards/platform-admin.guard';

interface AdminRequest {
  platformAdmin: { userId: string };
}

@Controller('admin')
@UseGuards(PlatformAdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  overview() {
    return this.admin.overview();
  }

  @Get('restaurants')
  restaurants(@Query('query') query?: string, @Query('status') status?: SubscriptionStatus) {
    return this.admin.listRestaurants(query, status);
  }

  @Post('restaurants/:id/suspend')
  suspend(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest, @Body() body: { reason?: string }) {
    return this.admin.suspendRestaurant(id, req.platformAdmin.userId, body?.reason);
  }

  @Post('restaurants/:id/unsuspend')
  unsuspend(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest) {
    return this.admin.unsuspendRestaurant(id, req.platformAdmin.userId);
  }

  @Get('users')
  users(@Query('query') query?: string) {
    return this.admin.listUsers(query);
  }

  @Get('audit-log')
  audit(@Query('take', new DefaultValuePipe(50), ParseIntPipe) take: number) {
    return this.admin.auditLog(Math.min(take, 200));
  }
}
