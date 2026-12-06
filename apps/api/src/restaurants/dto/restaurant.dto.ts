import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsTimeZone, Matches, Max, MaxLength, Min, MinLength, Validate, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import { SUPPORTED_CURRENCIES } from '../../common/currency';
import { isValidOpeningHours } from '../../common/opening-hours';
import type { OpeningHours } from '../../common/opening-hours';

@ValidatorConstraint({ name: 'isOpeningHours', async: false })
class IsOpeningHoursConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isValidOpeningHours(value);
  }
  defaultMessage(): string {
    return 'openingHours must map weekdays "0"-"6" (Sun-Sat) to at most 3 [open, close] HH:MM ranges; close earlier than open spans midnight; null clears';
  }
}

export class CreateRestaurantDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameFr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  descriptionEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  descriptionFr?: string;

  /** What the place serves, as the public directory prints it. Free text. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  cuisine?: string;

  /** The district the guest knows it by, as the directory prints it. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  area?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/, {
    message: 'slug must be 3-64 chars of a-z, 0-9 and dashes, not starting or ending with a dash',
  })
  slug?: string;

  @IsOptional()
  @IsIn(SUPPORTED_CURRENCIES as unknown as string[])
  currency?: string;

  @IsOptional()
  @IsIn(['ar', 'en', 'fr'])
  locale?: string;

  /** Minutes east of UTC, the owner's own number. Cairo is 120. */
  @IsOptional()
  @IsInt()
  @Min(-720)
  @Max(840)
  timezoneOffsetMinutes?: number;
}

export class UpdateRestaurantDto {
  /** Minutes from READY to delivered after which an order counts as delayed. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(240)
  courierDelayMinutes?: number;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameFr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  descriptionEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  descriptionFr?: string;

  /** What the place serves, as the public directory prints it. Free text. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  cuisine?: string;

  /** The district the guest knows it by, as the directory prints it. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  area?: string;

  @IsOptional()
  @IsIn(SUPPORTED_CURRENCIES as unknown as string[])
  currency?: string;

  @IsOptional()
  @IsIn(['ar', 'en', 'fr'])
  locale?: string;

  /** Minutes east of UTC, the owner's own number. Cairo is 120. */
  @IsOptional()
  @IsInt()
  @Min(-720)
  @Max(840)
  timezoneOffsetMinutes?: number;

  /** Where the restaurant is, dropped as a pin. Nullable: not every restaurant has one. */
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number | null;

  /** Where the stored offset came from: the pin's suggestion, or the owner's own number. */
  @IsOptional()
  @IsIn(['pin', 'manual'])
  timezoneSource?: 'pin' | 'manual' | null;
}

export class UpdateSettingsDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  /** Pass null to remove the logo. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  logoUrl?: string | null;

  /** Base preparation time shown on the public menu. Pass null to clear. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(360)
  prepMinutes?: number | null;

  /** Weekly opening hours, read at the restaurant's stored offset. Pass null to clear (always open). */
  @IsOptional()
  @Validate(IsOpeningHoursConstraint)
  openingHours?: OpeningHours | null;

  @IsOptional()
  @IsBoolean()
  autoPrint?: boolean;
}

/** The cashier's auto-print toggle on the orders board: one flag, nothing else. */
export class UpdateAutoPrintDto {
  @IsBoolean()
  autoPrint!: boolean;
}
