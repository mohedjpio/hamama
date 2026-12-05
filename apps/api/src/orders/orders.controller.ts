import {
  Body, Controller, Get, Put, MessageEvent, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Sse, UseGuards,
} from '@nestjs/common';
import { IsString, Length } from 'class-validator';
import { Observable } from 'rxjs';
import { OrderStatus, RestaurantRole } from '@prisma/client';
import { errors } from '../common/errors';
import { kitchenStatusEvent } from './orders.service';
import { KITCHEN_TARGETS } from './order-status-rules';
import { OrderReadService } from './orders-read.service';
import { OrdersService } from './orders.service';
import { OrderCouriersService } from './order-couriers.service';
import { OrderEditsService } from './order-edits.service';
import { PublicOrdersService } from './public-orders.service';
import { PublicOrderTrackingService } from './public-order-tracking.service';
import {
  ApplyDiscountDto, AssignCourierDto, RemoveDiscountDto, ChatMessageDto, ChatMuteDto, CollectOrderDto, CourierProfileDto, CourierStatusDto, CreateCounterOrderDto, CreateOrderDto, CreateTableOrderDto, ListOrdersQueryDto,
  EditOrderDto, UpdateCourierDto, UpdateOrderStatusDto,
} from './dto/orders.dto';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { OrderEventsService } from './order-events.service';
import { OrderChatService } from './order-chat.service';
import { CourierReportService } from './courier-report.service';
import { CurrentMembership, MembershipInfo, Public, RestaurantRoles } from '../common/decorators';
import { Delete, Inject, Ip, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_AVATAR_BYTES, STORAGE_DRIVER, StorageDriver, sniffImageMime } from '../media/storage.driver';

@Controller('restaurants/:restaurantId/orders')
@UseGuards(RestaurantGuard)
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly reads: OrderReadService,
    private readonly edits: OrderEditsService,
    private readonly orderEvents: OrderEventsService,
    private readonly chatService: OrderChatService,
    private readonly publicOrders: PublicOrdersService,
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

  /** Counter order: staff key in a walk-in or phone order. Cashier and up. */
  @Post()
  @RestaurantRoles(RestaurantRole.CASHIER)
  async createCounter(@CurrentMembership() m: MembershipInfo, @Body() dto: CreateCounterOrderDto) {
    const order = await this.publicOrders.createCounter(m.restaurantId, m.userId, dto);
    // The creator sees the customer's phone on the order they keyed in.
    return (await this.reads.decorate(m.restaurantId, [order], m.role, m.userId))[0];
  }

  @Get()
  @RestaurantRoles(RestaurantRole.KITCHEN)
  list(@CurrentMembership() m: MembershipInfo, @Query() q: ListOrdersQueryDto) {
    if (m.role === RestaurantRole.KITCHEN) return this.reads.listForKitchen(m.restaurantId, q.status, q.limit);
    return this.reads.list(m.restaurantId, q.status, q.limit, m.role, m.userId, {
      scope: q.scope, type: q.type, method: q.method,
    });
  }

  /** Edit an open order. Cashier and up; a cashier also types the edit password. */
  @Patch(':orderId')
  @RestaurantRoles(RestaurantRole.CASHIER)
  editOrder(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: EditOrderDto,
  ) {
    return this.edits.editOrder(m.restaurantId, orderId, dto, m.userId, m.role);
  }

  /**
   * A discount at the till: a fixed amount or a percentage off this order. It is
   * gated exactly like editing an order: a cashier and a manager type the
   * restaurant's edit password, the owner is not asked.
   */
  @Post(':orderId/discount')
  @RestaurantRoles(RestaurantRole.CASHIER)
  applyDiscount(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ApplyDiscountDto,
  ) {
    return this.edits.applyDiscount(m.restaurantId, orderId, dto, m.userId, m.role);
  }

  /**
   * Taking a discount back off: the order returns to its own total, and the
   * receipt to what it was. Same gate as applying one.
   */
  @Delete(':orderId/discount')
  @RestaurantRoles(RestaurantRole.CASHIER)
  removeDiscount(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: RemoveDiscountDto,
  ) {
    return this.edits.removeDiscount(m.restaurantId, orderId, m.userId, m.role, dto.editPassword);
  }

  @Get(':orderId')
  @RestaurantRoles(RestaurantRole.KITCHEN)
  get(@CurrentMembership() m: MembershipInfo, @Param('orderId', ParseUUIDPipe) orderId: string) {
    if (m.role === RestaurantRole.KITCHEN) return this.reads.getForKitchen(m.restaurantId, orderId);
    return this.reads.getForStaff(m.restaurantId, orderId, m.role, m.userId);
  }

  /**
   * Taking the money for a counter order. A pickup order is delivered by this
   * same tap; a delivery order keeps waiting for the courier.
   */
  @Post(':orderId/collect')
  @RestaurantRoles(RestaurantRole.CASHIER)
  async collect(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CollectOrderDto,
  ) {
    const updated = await this.orders.collect(m.restaurantId, orderId, m.userId, dto.collectedMethod, dto.deviceId);
    if (m.role === RestaurantRole.CASHIER) return (await this.reads.decorate(m.restaurantId, [updated], m.role, m.userId))[0];
    return updated;
  }

  /** Kitchen may only move CONFIRMED -> PREPARING -> READY; everything else is cashier and up. */
  @Patch(':orderId/status')
  @RestaurantRoles(RestaurantRole.KITCHEN)
  async updateStatus(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    if (m.role === RestaurantRole.KITCHEN && !KITCHEN_TARGETS.includes(dto.status)) throw errors.forbiddenRole();
    const updated = await this.orders.updateStatus(m.restaurantId, orderId, dto.status, m.userId, dto.collectedMethod ?? null, m.role, dto.editPassword);
    // A cashier gets the phone only on active orders, in this response too.
    if (m.role === RestaurantRole.CASHIER) return (await this.reads.decorate(m.restaurantId, [updated], m.role, m.userId))[0];
    return updated;
  }

  /** The order's chat with the customer and the courier. Cashier and up. */
  @Get(':orderId/chat')
  @RestaurantRoles(RestaurantRole.CASHIER)
  chat(@CurrentMembership() m: MembershipInfo, @Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.chatService.staffThread(m.restaurantId, orderId);
  }

  @Post(':orderId/chat')
  @RestaurantRoles(RestaurantRole.CASHIER)
  chatPost(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ChatMessageDto,
  ) {
    return this.chatService.staffPost(m.restaurantId, orderId, m.userId, dto.text);
  }

  /** Staff can hide a message from the thread. The row stays. */
  @Patch(':orderId/chat/:messageId/hide')
  @RestaurantRoles(RestaurantRole.CASHIER)
  hideMessage(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
  ) {
    return this.chatService.hide(m.restaurantId, orderId, messageId, m.userId);
  }

  /** Owner or manager silences one side of this order's chat. */
  @Patch(':orderId/chat/mute')
  @RestaurantRoles(RestaurantRole.MANAGER)
  muteChat(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ChatMuteDto,
  ) {
    return this.chatService.mute(m.restaurantId, orderId, dto.side, dto.muted);
  }

  @Patch(':orderId/courier-assignment')
  @RestaurantRoles(RestaurantRole.CASHIER)
  assignCourier(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: AssignCourierDto,
  ) {
    return this.orders.assignCourier(m.restaurantId, orderId, dto.courierUserId ?? null, m.role, dto.editPassword);
  }

  @Patch(':orderId/courier')
  @RestaurantRoles(RestaurantRole.CASHIER)
  updateCourier(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateCourierDto,
  ) {
    return this.orders.updateCourier(m.restaurantId, orderId, dto.name ?? null, dto.phone ?? null, m.role);
  }
}

@Controller('restaurants/:restaurantId/couriers')
@UseGuards(RestaurantGuard)
export class CouriersController {
  constructor(
    private readonly couriers: OrderCouriersService,
    private readonly report: CourierReportService,
  ) {}

  @Get()
  @RestaurantRoles(RestaurantRole.CASHIER)
  list(@CurrentMembership() m: MembershipInfo) {
    return this.couriers.listCouriers(m.restaurantId);
  }

  /**
   * The owner's courier page for one local day: deliveries, money collected by
   * method, timings and the per-order list. Manager and up; a courier, cashier
   * or kitchen account gets 403.
   */
  @Get('summary')
  @RestaurantRoles(RestaurantRole.MANAGER)
  summary(@CurrentMembership() m: MembershipInfo, @Query('date') date?: string) {
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw errors.badRequest('DATE_INVALID', 'date must be YYYY-MM-DD');
    }
    return this.report.summary(m.restaurantId, date);
  }

  @Get(':userId/orders')
  @RestaurantRoles(RestaurantRole.MANAGER)
  courierOrders(
    @CurrentMembership() m: MembershipInfo,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query('date') date?: string,
  ) {
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw errors.badRequest('DATE_INVALID', 'date must be YYYY-MM-DD');
    }
    return this.report.courierOrders(m.restaurantId, userId, date);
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
  constructor(
    private readonly couriers: OrderCouriersService,
    private readonly chatService: OrderChatService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
  ) {}

  @Get('orders')
  @RestaurantRoles(RestaurantRole.COURIER)
  board(@CurrentMembership() m: MembershipInfo) {
    return this.couriers.courierBoard(m.restaurantId, m.userId);
  }

  @Get('profile')
  @RestaurantRoles(RestaurantRole.COURIER)
  profile(@CurrentMembership() m: MembershipInfo) {
    if (m.role !== RestaurantRole.COURIER) throw errors.forbiddenRole();
    return this.couriers.courierProfile(m.restaurantId, m.userId);
  }

  /**
   * Only he can set these, including whether the customer sees his number.
   * The role check is exact: an owner is not a courier, so he cannot fill in
   * someone else's number, or his own, through this door.
   */
  @Patch('profile')
  @RestaurantRoles(RestaurantRole.COURIER)
  updateProfile(@CurrentMembership() m: MembershipInfo, @Body() dto: CourierProfileDto) {
    if (m.role !== RestaurantRole.COURIER) throw errors.forbiddenRole();
    return this.couriers.courierUpdateProfile(m.restaurantId, m.userId, dto);
  }

  /**
   * His own photo. Only the courier writes it: the role check is exact, so an
   * owner cannot set someone else's face, and a second courier cannot touch
   * the first one's. The bytes are sniffed, not trusted from the mime type.
   */
  @Post('photo')
  @RestaurantRoles(RestaurantRole.COURIER)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_AVATAR_BYTES } }))
  async uploadPhoto(
    @CurrentMembership() m: MembershipInfo,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string; originalname: string },
  ) {
    if (m.role !== RestaurantRole.COURIER) throw errors.forbiddenRole();
    if (!file) throw errors.badRequest('UPLOAD_MISSING', 'Attach a file field named "file"');
    if (file.buffer.length > MAX_AVATAR_BYTES) throw errors.badRequest('PHOTO_TOO_LARGE', 'Photo must be 2 MB or smaller');
    const mime = sniffImageMime(file.buffer);
    if (!mime) throw errors.badRequest('PHOTO_TYPE_INVALID', 'Photo must be a JPEG, PNG or WebP image');
    const stored = await this.storage.store({
      buffer: file.buffer,
      mimeType: mime,
      originalName: file.originalname,
    });
    const res = await this.couriers.courierSetPhoto(m.restaurantId, m.userId, stored.url);
    if (res.previous && res.previous !== stored.url) await this.storage.remove?.(res.previous);
    return { photoUrl: stored.url };
  }

  @Delete('photo')
  @RestaurantRoles(RestaurantRole.COURIER)
  async removePhoto(@CurrentMembership() m: MembershipInfo) {
    if (m.role !== RestaurantRole.COURIER) throw errors.forbiddenRole();
    const res = await this.couriers.courierClearPhoto(m.restaurantId, m.userId);
    if (res.previous) await this.storage.remove?.(res.previous);
    return { photoUrl: null };
  }

  /** The same order thread, from the courier's side. */
  @Get('orders/:orderId/chat')
  @RestaurantRoles(RestaurantRole.COURIER)
  chat(@CurrentMembership() m: MembershipInfo, @Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.chatService.courierThread(m.restaurantId, orderId, m.userId);
  }

  @Post('orders/:orderId/chat')
  @RestaurantRoles(RestaurantRole.COURIER)
  chatPost(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ChatMessageDto,
  ) {
    return this.chatService.courierPost(m.restaurantId, orderId, m.userId, dto.text);
  }

  @Patch('orders/:orderId/status')
  @RestaurantRoles(RestaurantRole.COURIER)
  setStatus(
    @CurrentMembership() m: MembershipInfo,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CourierStatusDto,
  ) {
    return this.couriers.courierSetStatus(m.restaurantId, m.userId, orderId, dto.status, dto.collectedMethod ?? null);
  }
}

/**
 * The customer's side of an order chat. The order's own random token is the
 * whole credential, so there is no slug and no phone here. A closed order's
 * thread is not there at all.
 */
@Public()
@Controller('public/order-chat')
export class PublicOrderChatController {
  constructor(private readonly chat: OrderChatService) {}

  @Get(':token')
  thread(@Param('token') token: string) {
    return this.chat.customerThread(token);
  }

  @Post(':token')
  post(@Param('token') token: string, @Body() dto: ChatMessageDto, @Ip() ip: string) {
    return this.chat.customerPost(token, dto.text, ip);
  }
}

@Public()
@Controller('public/menus/:slug/orders')
export class PublicOrdersController {
  constructor(
    private readonly publicOrders: PublicOrdersService,
    private readonly tracking: PublicOrderTrackingService,
  ) {}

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
    return this.tracking.lookup(slug.toLowerCase(), orderNumber, phone ?? '', ip ?? 'unknown');
  }

  @Post(':orderNumber/retry-payment')
  retryPayment(
    @Param('slug') slug: string,
    @Param('orderNumber', ParseIntPipe) orderNumber: number,
    @Body('customerPhone') phone: string,
    @Ip() ip: string,
  ) {
    return this.tracking.retryPayment(slug.toLowerCase(), orderNumber, phone ?? '', ip ?? 'unknown');
  }

  @Post(':orderNumber/cancel')
  cancel(
    @Param('slug') slug: string,
    @Param('orderNumber', ParseIntPipe) orderNumber: number,
    @Body('customerPhone') phone: string,
    @Ip() ip: string,
  ) {
    return this.tracking.cancel(slug.toLowerCase(), orderNumber, phone ?? '', ip ?? 'unknown');
  }
}

/** The restaurant's order edit password, 4 to 64 characters. */
export class SetEditPasswordDto {
  @IsString()
  @Length(4, 64)
  password!: string;
}

/**
 * The restaurant's one order edit password. A manager or the owner sets it and
 * can see only whether it exists; the password itself is never readable back.
 */
@Controller('restaurants/:restaurantId/order-edit-password')
@UseGuards(RestaurantGuard)
@RestaurantRoles(RestaurantRole.MANAGER)
export class OrderEditPasswordController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  state(@Param('restaurantId', ParseUUIDPipe) restaurantId: string) {
    return this.orders.editPasswordState(restaurantId);
  }

  @Put()
  set(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: SetEditPasswordDto,
  ) {
    return this.orders.setEditPassword(restaurantId, dto.password);
  }

  /** Clearing it turns the lock off for everyone below manager. */
  @Delete()
  clear(@Param('restaurantId', ParseUUIDPipe) restaurantId: string) {
    return this.orders.setEditPassword(restaurantId, null);
  }
}

/**
 * Guest ordering from a table QR. Public: the printed token is the credential.
 * There is no type picker and no payment here — the order is always DINE_IN and
 * the guest pays at the till.
 */
@Public()
@Controller('public/tables')
export class PublicTableOrdersController {
  constructor(private readonly publicOrders: PublicOrdersService) {}

  @Get(':token')
  context(@Param('token') token: string) {
    return this.publicOrders.tableContext(token);
  }

  @Post(':token/orders')
  create(@Param('token') token: string, @Body() dto: CreateTableOrderDto, @Ip() ip: string) {
    return this.publicOrders.createTableOrder(token, dto, ip ?? 'unknown');
  }
}
