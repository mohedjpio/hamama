import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsIn, IsInt, IsOptional,
  IsBoolean, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested,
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

const ORDER_STATUSES: OrderStatus[] = ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];

export class UpdateOrderStatusDto {
  @IsIn(ORDER_STATUSES)
  status!: OrderStatus;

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
