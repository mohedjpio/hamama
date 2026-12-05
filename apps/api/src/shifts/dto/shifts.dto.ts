import { IsNumber, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Opening a shift: the cashier confirms who he is with the code the manager
 * gave him. The code is the gate; name and phone are checked against his staff
 * record so a shared device cannot be opened under someone else's name.
 */
export class OpenShiftDto {
  /** Which till this is. One open shift per till, so two cashiers work side by side. */
  @IsString()
  @Length(6, 64)
  @Matches(/^[A-Za-z0-9._:-]+$/, { message: 'deviceId must be a simple device identifier' })
  deviceId!: string;

  @IsString()
  @Length(2, 60)
  name!: string;

  @IsString()
  @Matches(/^\+?[0-9][0-9\s()-]{6,22}$/, { message: 'phone must be a phone number' })
  phone!: string;

  @IsString()
  @Matches(/^[0-9]{4,8}$/, { message: 'pin must be 4 to 8 digits' })
  pin!: string;

  /** Cash in the drawer at the start, if the cashier counts it. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000000)
  openingCash?: number;
}

export class CloseShiftDto {
  /** Cash counted in the drawer at closing. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000000)
  countedCash?: number;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  note?: string;
}
