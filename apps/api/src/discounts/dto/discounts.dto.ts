import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, Length, Max, MaxLength } from 'class-validator';

/** A discount the shop defines once; the till then offers it as a choice. */
export class CreateDiscountPresetDto {
  @IsString()
  @Length(2, 60)
  name!: string;

  @IsIn(['AMOUNT', 'PERCENT'])
  kind!: 'AMOUNT' | 'PERCENT';

  /** The money for AMOUNT, the percentage for PERCENT (of the subtotal only). */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Max(1000000)
  value!: number;
}

export class UpdateDiscountPresetDto {
  @IsOptional()
  @IsString()
  @Length(2, 60)
  name?: string;

  @IsOptional()
  @IsIn(['AMOUNT', 'PERCENT'])
  kind?: 'AMOUNT' | 'PERCENT';

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Max(1000000)
  value?: number;

  /** Deactivating hides it from the till and leaves every past order as it was. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class DiscountsQueryDto {
  /** Local day or first day of the range, YYYY-MM-DD. Defaults to today. */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  from?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  to?: string;
}
