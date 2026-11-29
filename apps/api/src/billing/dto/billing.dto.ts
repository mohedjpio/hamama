import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CheckoutDto {
  @IsUUID()
  planId!: string;

  @IsIn(['MONTHLY', 'ANNUAL'])
  interval!: 'MONTHLY' | 'ANNUAL';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;
}
