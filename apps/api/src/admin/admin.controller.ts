import {
  Body, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, Patch, ParseUUIDPipe, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { SubscriptionStatus } from '@prisma/client';
import { AdminService } from './admin.service';
import { SuspendDto, CreateCouponDto, GrantAdminDto, CreateRoleDto, TotpCodeDto, ExtendTrialDto, ChangePlanDto } from './admin.dto';
import { CreatePlanDto, UpdatePlanDto } from './plan.dto';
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

  @Get('platform-stats')
  @AdminPermission('restaurants.read')
  platformStats(@Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number) {
    return this.admin.platformStats(Math.min(days, 365));
  }

  @Get('restaurants')
  @AdminPermission('restaurants.read')
  restaurants(@Query('query') query?: string, @Query('status') status?: SubscriptionStatus) {
    return this.admin.listRestaurants(query, status);
  }

  @Post('restaurants/:id/suspend')
  @AdminPermission('restaurants.suspend')
  suspend(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest, @Body() body: SuspendDto) {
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
  createCoupon(@Req() req: AdminRequest, @Body() body: CreateCouponDto) {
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

  // ---------- Restaurant log ----------

  /** The caller's own role and permissions: the console's source of truth for
   *  which tabs to show, the same rows the API's guard checks. */
  @Get('me')
  me(@Req() req: AdminRequest) {
    return this.admin.me(req.platformAdmin.userId);
  }

  /**
   * The per-restaurant timeline: platform actions and system events, newest
   * first. Reading a single restaurant through this endpoint is itself a read
   * of that restaurant, so it is recorded (coalesced to one row per minute).
   */
  @Get('restaurant-log')
  @AdminPermission('restaurants.log.view')
  async restaurantLog(
    @Req() req: AdminRequest,
    @Query('restaurantId') restaurantId?: string,
    @Query('take', new DefaultValuePipe(100), ParseIntPipe) take = 100,
  ) {
    // Recorded first, so the read that just happened is in the list it returns.
    if (restaurantId) await this.admin.recordView(req.platformAdmin.userId, restaurantId);
    return this.admin.restaurantLog({ restaurantId, take });
  }

  // ---------- Platform admins & roles ----------

  @Get('admins')
  @AdminPermission('admins.manage')
  admins() {
    return this.admin.listAdmins();
  }

  @Post('admins')
  @AdminPermission('admins.manage')
  grantAdmin(@Req() req: AdminRequest, @Body() body: GrantAdminDto) {
    return this.admin.grantAdmin(req.platformAdmin.userId, body.email, body.roleId);
  }

  @Post('admins/:userId/revoke')
  @AdminPermission('admins.manage')
  revokeAdmin(@Req() req: AdminRequest, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.admin.revokeAdmin(req.platformAdmin.userId, userId);
  }

  @Get('roles')
  @AdminPermission('admins.manage')
  roles() {
    return this.admin.listRoles();
  }

  @Post('roles')
  @AdminPermission('admins.manage')
  createRole(@Req() req: AdminRequest, @Body() body: CreateRoleDto) {
    return this.admin.createRole(req.platformAdmin.userId, body.name, body.permissions ?? []);
  }

  /** Replace a role's permissions - how restaurants.log.view reaches a role. */
  @Patch('roles/:id/permissions')
  @AdminPermission('admins.manage')
  setRolePermissions(@Req() req: AdminRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: { permissions?: string[] }) {
    return this.admin.setRolePermissions(req.platformAdmin.userId, id, body?.permissions ?? []);
  }

  // ---------- Admin 2FA (self-service for the signed-in admin) ----------

  @Post('2fa/setup')
  totpSetup(@Req() req: AdminRequest) {
    return this.admin.totpSetup(req.platformAdmin.userId);
  }

  @Post('2fa/enable')
  totpEnable(@Req() req: AdminRequest, @Body() body: TotpCodeDto) {
    return this.admin.totpEnable(req.platformAdmin.userId, body.code);
  }

  @Post('2fa/disable')
  totpDisable(@Req() req: AdminRequest, @Body() body: TotpCodeDto) {
    return this.admin.totpDisable(req.platformAdmin.userId, body.code);
  }

  // ---------- Subscription actions ----------

  @Get('plans')
  @AdminPermission('restaurants.read')
  plans() {
    return this.admin.listPlans();
  }

  @Get('plans/all')
  @AdminPermission('plans.manage')
  allPlans() {
    return this.admin.listAllPlans();
  }

  @Post('plans')
  @AdminPermission('plans.manage')
  createPlan(@Req() req: AdminRequest, @Body() body: CreatePlanDto) {
    return this.admin.createPlan(req.platformAdmin.userId, body);
  }

  @Patch('plans/:id')
  @AdminPermission('plans.manage')
  updatePlan(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest, @Body() body: UpdatePlanDto) {
    return this.admin.updatePlan(req.platformAdmin.userId, id, body);
  }

  @Post('plans/:id/deactivate')
  @AdminPermission('plans.manage')
  deactivatePlan(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest) {
    return this.admin.setPlanActive(req.platformAdmin.userId, id, false);
  }

  @Post('plans/:id/activate')
  @AdminPermission('plans.manage')
  activatePlan(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest) {
    return this.admin.setPlanActive(req.platformAdmin.userId, id, true);
  }

  @Post('restaurants/:id/extend-trial')
  @AdminPermission('restaurants.suspend')
  extendTrial(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest, @Body() body: ExtendTrialDto) {
    return this.admin.extendTrial(id, req.platformAdmin.userId, Number(body?.days));
  }

  @Post('restaurants/:id/change-plan')
  @AdminPermission('restaurants.suspend')
  changePlan(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest, @Body() body: ChangePlanDto) {
    return this.admin.changePlan(id, req.platformAdmin.userId, body.planId);
  }

  @Post('restaurants/:id/activate')
  @AdminPermission('restaurants.suspend')
  activate(@Param('id', ParseUUIDPipe) id: string, @Req() req: AdminRequest) {
    return this.admin.activateSubscription(id, req.platformAdmin.userId);
  }

  // ---------- Platform analytics ----------

  @Get('analytics')
  @AdminPermission('restaurants.read')
  analytics(@Query('days', new DefaultValuePipe(14), ParseIntPipe) days: number) {
    return this.admin.analytics(days);
  }
}
