import {
  Body, Controller, Get, MessageEvent, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Sse, UseGuards,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { OrderStatus, RestaurantRole } from '@prisma/client';
import { errors } from '../common/errors';
import { KITCHEN_TARGETS, kitchenStatusEvent } from './orders.service';
import { OrdersService } from './orders.service';
import { PublicOrdersService } from './public-orders.service';
import {
  AssignCourierDto, CourierStatusDto, CreateOrderDto, ListOrdersQueryDto, UpdateCourierDto, UpdateOrderStatusDto,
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
  @RestaurantRoles(RestaurantRole.KITCHEN)
  stream(@CurrentMembership() m: MembershipInfo): Observable<MessageEvent> {
    const kitchen = m.role === RestaurantRole.KITCHEN;
    return new Observable<MessageEvent>((subscriber) => {
      // The kitchen never receives customer-order events (names, totals);
      // it only gets PII-free status events for the statuses it works on.
      const unsubscribeNew = kitchen
        ? () => undefined
        : this.orderEvents.subscribe(m.restaurantId, (event) => {
            subscriber.next({ type: 'new-order', data: event } as MessageEvent);
          });
      const unsubscribeStatus = this.orderEvents.subscribeStatus(m.restaurantId, (event) => {
        const out = kitchen ? kitchenStatusEvent(event) : event;
        if (!out) return;
        subscriber.next({ type: 'order-status', data: out } as MessageEvent);
      });
      const unsubscribe = () => { unsubscribeNew(); unsubscribeStatus(); };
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
  @RestaurantRoles(RestaurantRole.KITCHEN)
  list(@CurrentMembership() m: MembershipInfo, @Query() q: ListOrdersQueryDto) {
    if (m.role === RestaurantRole.KITCHEN) return this.orders.listForKitchen(m.restaurantId, q.status, q.limit);
    return this.orders.list(m.restaurantId, q.status, q.limit);
  }

  @Get(':orderId')
  @RestaurantRoles(RestaurantRole.KITCHEN)
  get(@CurrentMembership() m: MembershipInfo, @Param('orderId', ParseUUIDPipe) orderId: string) {
    if (m.role === RestaurantRole.KITCHEN) return this.orders.getForKitchen(m.restaurantId, orderId);
    return this.orders.get(m.restaurantId, orderId);
  }

  /** Kitchen may only move CONFIRMED -> PREPARING -> READY; everything else is cashier and up. */
  @Patch(':orderId/status')
  @RestaurantRoles(RestaurantRole.KITCHEN)
  updateStatus(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    if (m.role === RestaurantRole.KITCHEN && !KITCHEN_TARGETS.includes(dto.status)) throw errors.forbiddenRole();
    return this.orders.updateStatus(m.restaurantId, orderId, dto.status, m.userId, dto.collectedMethod ?? null);
  }

  @Patch(':orderId/courier-assignment')
  @RestaurantRoles(RestaurantRole.CASHIER)
  assignCourier(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: AssignCourierDto,
  ) {
    return this.orders.assignCourier(m.restaurantId, orderId, dto.courierUserId ?? null);
  }

  @Patch(':orderId/courier')
  @RestaurantRoles(RestaurantRole.CASHIER)
  updateCourier(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateCourierDto,
  ) {
    return this.orders.updateCourier(m.restaurantId, orderId, dto.name ?? null, dto.phone ?? null);
  }
}

@Controller('restaurants/:restaurantId/couriers')
@UseGuards(RestaurantGuard)
export class CouriersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @RestaurantRoles(RestaurantRole.CASHIER)
  list(@CurrentMembership() m: MembershipInfo) {
    return this.orders.listCouriers(m.restaurantId);
  }
}

/**
 * The courier's own surface: his assigned orders and the two moves he may make.
 * Nothing else of the restaurant is reachable from here, and a staff role is
 * refused, so the two surfaces never overlap.
 */
@Controller('restaurants/:restaurantId/courier')
@UseGuards(RestaurantGuard)
export class CourierSelfController {
  constructor(private readonly orders: OrdersService) {}

  @Get('orders')
  @RestaurantRoles(RestaurantRole.COURIER)
  board(@CurrentMembership() m: MembershipInfo) {
    return this.orders.courierBoard(m.restaurantId, m.userId);
  }

  @Patch('orders/:orderId/status')
  @RestaurantRoles(RestaurantRole.COURIER)
  setStatus(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CourierStatusDto,
  ) {
    return this.orders.courierSetStatus(m.restaurantId, m.userId, orderId, dto.status, dto.collectedMethod ?? null);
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

  @Post(':orderNumber/cancel')
  cancel(
    @Param('slug') slug: string,
    @Param('orderNumber', ParseIntPipe) orderNumber: number,
    @Body('customerPhone') phone: string,
    @Ip() ip: string,
  ) {
    return this.publicOrders.cancel(slug.toLowerCase(), orderNumber, phone ?? '', ip ?? 'unknown');
  }
}
