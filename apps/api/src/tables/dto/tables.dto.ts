import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';

export class CreateTableDto {
  /** Owner-set label printed on the QR sheet ("طاولة 1", "T4"). Unique per restaurant. */
  @IsString()
  @Length(1, 40)
  name!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  capacity?: number;
}

export class UpdateTableDto {
  @IsOptional()
  @IsString()
  @Length(1, 40)
  name?: string;

  /** null clears the capacity; omitting it leaves it alone. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  capacity?: number | null;
}

export class ReorderTablesDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('4', { each: true })
  orderedIds!: string[];
}
