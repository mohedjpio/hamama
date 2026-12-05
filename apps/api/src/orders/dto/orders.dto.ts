import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsIn, IsInt, IsOptional,
  IsBoolean, IsNumber, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { OrderStatus, OrderType } from '@prisma/client';

export class CreateOrderItemDto {
  @IsUUID()
  productId!: string;

  @IsOptional()
  @IsUUID()
  variantId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('4', { each: true })
  modifierOptionIds?: string[];

  @IsInt()
  @Min(1)
  @Max(20)
  quantity!: number;
}

export class CreateOrderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];

  @IsEnum(OrderType)
  type!: OrderType;

  // CASH (default, pay on delivery/pickup) or ONLINE (Paymob checkout; the
  // response carries a paymentUrl and the order is PENDING until the webhook).
  @IsOptional()
  @IsIn(['CASH', 'ONLINE'])
  paymentMethod?: 'CASH' | 'ONLINE';

  @IsString()
  @Length(2, 100)
  customerName!: string;

  // Loose shape here; digits are counted after normalization in the service.
  @IsString()
  @Matches(/^\+?[0-9][0-9\s()-]{6,22}$/)
  customerPhone!: string;

  // Required for DELIVERY (enforced in the service), optional for PICKUP.
  @IsOptional()
  @IsString()
  @Length(5, 300)
  customerAddress?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  customerNotes?: string;

  // Required for DELIVERY when the restaurant has active zones; ignored for PICKUP.
  @IsOptional()
  @IsUUID()
  deliveryZoneId?: string;
}

/** A counter (walk-in or phone) order keyed in by staff. Name and phone required, address optional. */
export class CreateCounterOrderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];

  /** Defaults to PICKUP (customer at the counter). */
  @IsOptional()
  @IsIn(['DELIVERY', 'PICKUP'])
  type?: 'DELIVERY' | 'PICKUP';

  @IsString()
  @Length(2, 100)
  customerName!: string;

  @IsString()
  @Matches(/^\+?[0-9][0-9\s()-]{6,22}$/)
  customerPhone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  customerAddress?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  customerNotes?: string;

  @IsOptional()
  @IsUUID()
  deliveryZoneId?: string;

  /** The till keying the order in; the open shift on it owns the order. */
  @IsOptional()
  @IsString()
  @Length(6, 64)
  deviceId?: string;
}

/** Taking the money for a counter order. A pickup order completes with it. */
export class CollectOrderDto {
  @IsIn(['CASH', 'CARD', 'INSTAPAY', 'EWALLET'])
  collectedMethod!: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET';

  /**
   * The till taking the money. One cashier account can be open on more than one
   * device, so this is what says which drawer a table order counts against.
   */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  deviceId?: string;
}

const ORDER_STATUSES: OrderStatus[] = ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];

export class UpdateOrderStatusDto {
  @IsIn(ORDER_STATUSES)
  status!: OrderStatus;

  /** The restaurant's order edit password. A cashier needs it to cancel. */
  @IsOptional()
  @IsString()
  @Length(4, 64)
  editPassword?: string;

  // Optional for staff: a COD order they complete may record how the cash came
  // in. The courier's own endpoint requires it (see CourierStatusDto).
  @IsOptional()
  @IsIn(['CASH', 'CARD', 'INSTAPAY', 'EWALLET'])
  collectedMethod?: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET';
}

export class AssignCourierDto {
  // null unassigns.
  @IsOptional()
  @IsUUID()
  courierUserId?: string | null;

  /** The restaurant's order edit password. Cashier and manager need it; the owner does not. */
  @IsOptional()
  @IsString()
  @Length(4, 64)
  editPassword?: string;
}

export class UpdateCourierDto {
  @IsOptional()
  @IsString()
  @Length(2, 60)
  name?: string;

  // Loose shape; digits are counted after normalization in the service.
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9][0-9\s()-]{6,22}$/)
  phone?: string;
}

export class ListOrdersQueryDto {
  @IsOptional()
  @IsIn(ORDER_STATUSES)
  status?: OrderStatus;

  /** `history` returns finished orders only (delivered or cancelled), newest first. */
  @IsOptional()
  @IsIn(['live', 'history'])
  scope?: 'live' | 'history';

  @IsOptional()
  @IsIn(['DELIVERY', 'PICKUP'])
  type?: 'DELIVERY' | 'PICKUP';

  /** How the money came in. ONLINE means paid online, the rest are collection methods. */
  @IsOptional()
  @IsIn(['CASH', 'CARD', 'INSTAPAY', 'EWALLET', 'ONLINE'])
  method?: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | 'ONLINE';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

/** What a courier may set on his own order: pickup, then delivered. Never cancel. */
export class CourierStatusDto {
  @IsIn(['OUT_FOR_DELIVERY', 'COMPLETED'])
  status!: 'OUT_FOR_DELIVERY' | 'COMPLETED';

  // Required when he delivers a cash order, refused on an order paid online.
  @IsOptional()
  @IsIn(['CASH', 'CARD', 'INSTAPAY', 'EWALLET'])
  collectedMethod?: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET';
}

/**
 * The courier's own contact details. He is the only one who may set them: the
 * restaurant cannot publish his number for him.
 */
export class CourierProfileDto {
  /** Digits, spaces, dashes and a leading +. Empty clears it. */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(/^\+?[0-9][0-9\s-]{6,18}$|^$/, { message: 'phone must be a phone number' })
  phone?: string;

  @IsOptional()
  @IsBoolean()
  sharePhone?: boolean;
}

/** One chat message. Text only, 500 characters; links are stripped to text. */
export class ChatMessageDto {
  @IsString()
  @Length(1, 500)
  text!: string;
}

export class ChatMuteDto {
  @IsIn(['CUSTOMER', 'COURIER'])
  side!: 'CUSTOMER' | 'COURIER';

  @IsBoolean()
  muted!: boolean;
}

export class EditOrderItemDto {
  /** An existing line to keep (its price stays as it was when ordered). */
  @IsOptional()
  @IsUUID()
  orderItemId?: string;

  /** A new line, priced from the menu like any other order. */
  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsUUID()
  variantId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('4', { each: true })
  modifierOptionIds?: string[];

  @IsInt()
  @Min(1)
  @Max(20)
  quantity!: number;
}

/** Everything is optional: only what is sent is changed. Lines not listed in `items` are removed. */
/**
 * A discount typed at the till. It is real money: the order's total drops with
 * it, and the collected amount, the shift close, the reports and the receipt
 * all read that total.
 */
export class ApplyDiscountDto {
  /**
   * A preset the shop defined. When it is given, its kind and value win over the
   * two manual fields below, and its name is copied onto the order.
   */
  @IsOptional()
  @IsUUID()
  presetId?: string;

  /** AMOUNT is a sum of money, PERCENT is a share of the subtotal (never the delivery fee). */
  @IsOptional()
  @IsIn(['AMOUNT', 'PERCENT'])
  kind?: 'AMOUNT' | 'PERCENT';

  /** The money for AMOUNT, the percentage for PERCENT. Required when there is no preset. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Max(1000000)
  value?: number;

  /** Why it was given, for the record. Never printed on the receipt. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  /** The restaurant's order edit password. A cashier or a manager needs it; the owner does not. */
  @IsOptional()
  @IsString()
  @Length(4, 64)
  editPassword?: string;
}

/** Taking a discount back off an order: the money returns to what it was. */
export class RemoveDiscountDto {
  /** The restaurant's order edit password. A cashier or a manager needs it; the owner does not. */
  @IsOptional()
  @IsString()
  @Length(4, 64)
  editPassword?: string;
}

export class EditOrderDto {
  /** The restaurant's order edit password. A cashier needs it; manager and owner do not. */
  @IsOptional()
  @IsString()
  @Length(4, 64)
  editPassword?: string;

  @IsOptional()
  @IsString()
  @Length(2, 100)
  customerName?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9][0-9\s()-]{6,22}$/)
  customerPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  customerAddress?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  customerNotes?: string;

  @IsOptional()
  @IsIn(['DELIVERY', 'PICKUP'])
  type?: 'DELIVERY' | 'PICKUP';

  @IsOptional()
  @IsUUID()
  deliveryZoneId?: string;

  @IsOptional()
  @IsIn(['CASH', 'ONLINE'])
  paymentMethod?: 'CASH' | 'ONLINE';
  /** Corrects how the money came in, while the order's shift is still open. */
  @IsOptional()
  @IsIn(['CASH', 'CARD', 'INSTAPAY', 'EWALLET'])
  collectedMethod?: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET';


  /** null unassigns. */
  @IsOptional()
  @IsUUID()
  courierUserId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => EditOrderItemDto)
  items?: EditOrderItemDto[];
}

/**
 * A guest ordering from a table QR. No phone, no address, no account: the name
 * is the only thing the guest types, and it is what the till and the slip show.
 * Deliberately tolerant: one word is fine, spaces are fine, Arabic-Indic digits
 * are fine. Only length is enforced.
 */
export class CreateTableOrderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];

  @IsString()
  @Length(2, 24)
  guestName!: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  notes?: string;
}
