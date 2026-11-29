import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export const MENU_EVENT_TYPES = ['view', 'product_view', 'category_view', 'qr_scan'] as const;
export type MenuEventType = (typeof MENU_EVENT_TYPES)[number];

export class IngestEventDto {
  @IsIn(MENU_EVENT_TYPES as unknown as string[])
  type!: MenuEventType;

  @IsOptional()
  @IsUUID()
  productId?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  deviceType?: string;

  /** Opaque, daily-rotating visitor key generated client-side; never an identity. */
  @IsOptional()
  @IsString()
  @MaxLength(128)
  visitorKey?: string;
}
