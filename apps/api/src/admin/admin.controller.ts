import {
  Body, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { SubscriptionStatus } from '@prisma/client';
import { AdminService } from './admin.service';
import { PlatformAdminGuard } from '../common/guards/platform-admin.guard';
import { AdminPermission } from '../common/decorators';

interface AdminRequest {
  platformAdmin: { userId: string };
}

@Controller('admin')
@UseGuards(PlatformAdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  @AdminPermission('restaurants.read')
  overview() {
    return this.admin.overview();
  }

  @Get('restaurants')
  @AdminPermission('restaurants.read')
  restaurants(@Query('query') query?: string, @Query('status') status?: SubscriptionStatus) {
    return this.admin.listRestaurants(query, status);
  }

  @Post('restaurants/:id/suspend')
  @AdminPermission('restaurants.suspend')
  suspend(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest, @Body() body: { reason?: string }) {
    return this.admin.suspendRestaurant(id, req.platformAdmin.userId, body?.reason);
  }

  @Post('restaurants/:id/unsuspend')
  @AdminPermission('restaurants.suspend')
  unsuspend(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest) {
    return this.admin.unsuspendRestaurant(id, req.platformAdmin.userId);
  }

  @Get('users')
  @AdminPermission('users.read')
  users(@Query('query') query?: string) {
    return this.admin.listUsers(query);
  }

  @Post('coupons')
  @AdminPermission('coupons.manage')
  createCoupon(@Req() req: AdminRequest, @Body() body: { code: string; percentOff?: number; amountOff?: number; maxRedemptions?: number; expiresAt?: string }) {
    return this.admin.createCoupon(req.platformAdmin.userId, body);
  }

  @Get('coupons')
  @AdminPermission('coupons.manage')
  coupons() {
    return this.admin.listCoupons();
  }

  @Post('coupons/:id/deactivate')
  @AdminPermission('coupons.manage')
  deactivateCoupon(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest) {
    return this.admin.deactivateCoupon(req.platformAdmin.userId, id);
  }

  @Get('audit-log')
  @AdminPermission('audit.read')
  audit(@Query('take', new DefaultValuePipe(50), ParseIntPipe) take: number) {
    return this.admin.auditLog(Math.min(take, 200));
  }
}
