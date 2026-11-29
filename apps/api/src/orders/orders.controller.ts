import {
  Body, Controller, Get, MessageEvent, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Sse, UseGuards,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { RestaurantRole } from '@prisma/client';
import { OrdersService } from './orders.service';
import { PublicOrdersService } from './public-orders.service';
import {
  CreateOrderDto, ListOrdersQueryDto, UpdateCourierDto, UpdateOrderStatusDto,
} from './dto/orders.dto';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { OrderEventsService } from './order-events.service';
import { CurrentMembership, MembershipInfo, Public, RestaurantRoles } from '../common/decorators';
import { Ip } from '@nestjs/common';

@Controller('restaurants/:restaurantId/orders')
@UseGuards(RestaurantGuard)
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly orderEvents: OrderEventsService,
  ) {}

  /**
   * Server-sent events: pushes `new-order` (data = NewOrderEvent) the moment a
   * customer order commits, plus a `ping` every 25s so proxies keep the line
   * open. STAFF and up. The dashboard reads it with fetch + Authorization,
   * since EventSource cannot send headers.
   */
  @Sse('stream')
  @RestaurantRoles(RestaurantRole.STAFF)
  stream(@CurrentMembership() m: MembershipInfo): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const unsubscribe = this.orderEvents.subscribe(m.restaurantId, (event) => {
        subscriber.next({ type: 'new-order', data: event } as MessageEvent);
      });
      const heartbeat = setInterval(() => {
        subscriber.next({ type: 'ping', data: { ts: Date.now() } } as MessageEvent);
      }, 25000);
      return () => {
        unsubscribe();
        clearInterval(heartbeat);
      };
    });
  }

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

  @Patch(':orderId/courier')
  @RestaurantRoles(RestaurantRole.STAFF)
  updateCourier(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateCourierDto,
  ) {
    return this.orders.updateCourier(m.restaurantId, orderId, dto.name ?? null, dto.phone ?? null);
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

  @Post(':orderNumber/retry-payment')
  retryPayment(
    @Param('slug') slug: string,
    @Param('orderNumber', ParseIntPipe) orderNumber: number,
    @Body('customerPhone') phone: string,
    @Ip() ip: string,
  ) {
    return this.publicOrders.retryPayment(slug.toLowerCase(), orderNumber, phone ?? '', ip ?? 'unknown');
  }
}
