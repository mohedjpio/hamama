import { Allow, ArrayMaxSize, IsArray, IsEmail, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export const ADMIN_PERMISSIONS = [
  'admins.manage', 'audit.read', 'coupons.manage', 'plans.manage', 'restaurants.read', 'restaurants.suspend', 'users.read',
] as const;

export class SuspendDto {
  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

export class CreateCouponDto {
  @IsString() @Matches(/^[A-Za-z0-9_.-]{2,40}$/, { message: 'code must be 2-40 chars: letters, digits, . - or _' })
  code!: string;

  // Range rules live in AdminService.createCoupon (they return COUPON_* codes).
  @Allow() percentOff?: number;
  @Allow() amountOff?: number;

  @IsOptional() @IsInt() @Min(1) @Max(1_000_000)
  maxRedemptions?: number;

  @IsOptional() @IsISO8601()
  expiresAt?: string;
}

export class GrantAdminDto {
  @IsEmail() @MaxLength(254)
  email!: string;

  @IsUUID()
  roleId!: string;
}

export class CreateRoleDto {
  @IsString() @MinLength(1) @MaxLength(60)
  name!: string;

  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsIn(ADMIN_PERMISSIONS as unknown as string[], { each: true })
  permissions?: string[];
}

export class TotpCodeDto {
  @IsString() @Matches(/^\d{6}$/, { message: 'code must be 6 digits' })
  code!: string;
}

export class ExtendTrialDto {
  @IsInt() @Min(1) @Max(365)
  days!: number;
}

export class ChangePlanDto {
  @IsUUID()
  planId!: string;
}
