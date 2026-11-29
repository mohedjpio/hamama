import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateMenuDto {
  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameFr?: string;
}

export class UpdateMenuDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameFr?: string;

  @IsOptional() @IsUUID()
  themeId?: string | null;
}

export class CreateCategoryDto {
  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameFr?: string;
}

export class UpdateCategoryDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameFr?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class ReorderDto {
  @IsArray() @ArrayMinSize(1) @IsUUID('4', { each: true })
  orderedIds!: string[];
}

export class CreateProductDto {
  @IsString() @MinLength(1) @MaxLength(160)
  name!: string;

  @IsOptional() @IsString() @MaxLength(160)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(160)
  nameFr?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  descriptionEn?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  descriptionFr?: string;

  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000000)
  basePrice!: number;
}

export class UpdateProductDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(160)
  name?: string;

  @IsOptional() @IsString() @MaxLength(160)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(160)
  nameFr?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  descriptionEn?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  descriptionFr?: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000000)
  basePrice?: number;

  @IsOptional() @IsBoolean()
  isAvailable?: boolean;

  @IsOptional() @IsUUID()
  categoryId?: string; // move to another category (same restaurant)
}

export class CreateVariantDto {
  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameFr?: string;

  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000000)
  price!: number;
}

export class UpdateVariantDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameFr?: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100000000)
  price?: number;

  @IsOptional() @IsBoolean()
  isAvailable?: boolean;
}

export class CreateModifierGroupDto {
  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameFr?: string;

  @IsInt() @Min(0) @Max(50)
  minSelections!: number;

  @IsInt() @Min(1) @Max(50)
  maxSelections!: number;
}

export class UpdateModifierGroupDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameFr?: string;

  @IsOptional() @IsInt() @Min(0) @Max(50)
  minSelections?: number;

  @IsOptional() @IsInt() @Min(1) @Max(50)
  maxSelections?: number;
}

export class CreateModifierOptionDto {
  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameFr?: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(-1000000) @Max(1000000)
  priceAdjustment?: number;
}

export class UpdateModifierOptionDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameEn?: string;

  @IsOptional() @IsString() @MaxLength(120)
  nameFr?: string;

  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(-1000000) @Max(1000000)
  priceAdjustment?: number;

  @IsOptional() @IsBoolean()
  isAvailable?: boolean;
}

export class AttachModifierGroupDto {
  @IsUUID()
  groupId!: string;
}

export class AddProductImageDto {
  @IsString() @IsNotEmpty() @MaxLength(500)
  url!: string;

  @IsOptional() @IsString() @MaxLength(200)
  altText?: string;

  @IsOptional() @IsInt() @Min(0)
  sortOrder?: number;
}

export class SetDesignSettingDto {
  @IsString() @MinLength(1) @MaxLength(80)
  key!: string;

  @IsNotEmpty()
  value!: Record<string, unknown>;
}

export class BulkReorderItem {
  @IsUUID() id!: string;
  @IsInt() @Min(0) sortOrder!: number;
}

export class BulkReorderDto {
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => BulkReorderItem)
  items!: BulkReorderItem[];
}
