import {
  Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, UseGuards,
} from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { OrdersService } from './orders.service';
import { PublicOrdersService } from './public-orders.service';
import {
  CreateOrderDto, ListOrdersQueryDto, UpdateOrderStatusDto,
} from './dto/orders.dto';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { CurrentMembership, MembershipInfo, Public, RestaurantRoles } from '../common/decorators';
import { Ip } from '@nestjs/common';

@Controller('restaurants/:restaurantId/orders')
@UseGuards(RestaurantGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @RestaurantRoles(RestaurantRole.STAFF)
  list(@CurrentMembership() m: MembershipInfo, @Query() q: ListOrdersQueryDto) {
    return this.orders.list(m.restaurantId, q.status, q.limit);
  }

  @Get(':orderId')
  @RestaurantRoles(RestaurantRole.STAFF)
  get(@CurrentMembership() m: MembershipInfo, @Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.orders.get(m.restaurantId, orderId);
  }

  @Patch(':orderId/status')
  @RestaurantRoles(RestaurantRole.STAFF)
  updateStatus(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.orders.updateStatus(m.restaurantId, orderId, dto.status);
  }
}

@Public()
@Controller('public/menus/:slug/orders')
export class PublicOrdersController {
  constructor(private readonly publicOrders: PublicOrdersService) {}

  @Post()
  create(@Param('slug') slug: string, @Body() dto: CreateOrderDto, @Ip() ip: string) {
    return this.publicOrders.create(slug.toLowerCase(), dto, ip ?? 'unknown');
  }

  @Get(':orderNumber')
  lookup(
    @Param('slug') slug: string,
    @Param('orderNumber', ParseIntPipe) orderNumber: number,
    @Query('phone') phone: string,
    @Ip() ip: string,
  ) {
    return this.publicOrders.lookup(slug.toLowerCase(), orderNumber, phone ?? '', ip ?? 'unknown');
  }
}
