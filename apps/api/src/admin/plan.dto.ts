import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

// Prices are decimals with at most 2 places; limits are whole numbers, null = unlimited.
const PRICE = { maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false } as const;
const nullable = () => Transform(({ value }) => (value === '' ? null : value));

export class CreatePlanDto {
  /** Stable id used in code and URLs. Cannot change later. */
  @IsString() @Matches(/^[a-z][a-z0-9_-]{1,31}$/, { message: 'code must be 2-32 chars: lowercase letters, digits, - or _' })
  code!: string;

  @IsString() @MinLength(1) @MaxLength(60)
  name!: string;

  @IsNumber(PRICE) @Min(0) @Max(10_000_000)
  monthlyPrice!: number;

  @IsNumber(PRICE) @Min(0) @Max(100_000_000)
  annualPrice!: number;

  @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter ISO code' })
  currency?: string;

  @IsOptional() @nullable() @IsInt() @Min(0) @Max(1_000_000)
  maxProducts?: number | null;

  @IsOptional() @nullable() @IsInt() @Min(0) @Max(100_000)
  maxMenus?: number | null;

  @IsOptional() @nullable() @IsInt() @Min(0) @Max(50)
  maxTeamMembers?: number | null;

  @IsOptional() @nullable() @IsInt() @Min(0) @Max(1_000_000)
  maxStorageMb?: number | null;

  @IsOptional() @IsBoolean() staffAccounts?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(50) maxCouriers?: number;
  @IsOptional() @IsBoolean() analyticsEnabled?: boolean;
  @IsOptional() @IsBoolean() advancedCustomization?: boolean;
}

/** Same fields, all optional. `code` and `currency` are deliberately not editable. */
export class UpdatePlanDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(60) name?: string;
  @IsOptional() @IsNumber(PRICE) @Min(0) @Max(10_000_000) monthlyPrice?: number;
  @IsOptional() @IsNumber(PRICE) @Min(0) @Max(100_000_000) annualPrice?: number;
  @IsOptional() @nullable() @IsInt() @Min(0) @Max(1_000_000) maxProducts?: number | null;
  @IsOptional() @nullable() @IsInt() @Min(0) @Max(100_000) maxMenus?: number | null;
  @IsOptional() @nullable() @IsInt() @Min(0) @Max(50) maxTeamMembers?: number | null;
  @IsOptional() @nullable() @IsInt() @Min(0) @Max(1_000_000) maxStorageMb?: number | null;
  @IsOptional() @IsBoolean() staffAccounts?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(50) maxCouriers?: number;
  @IsOptional() @IsBoolean() analyticsEnabled?: boolean;
  @IsOptional() @IsBoolean() advancedCustomization?: boolean;
}
