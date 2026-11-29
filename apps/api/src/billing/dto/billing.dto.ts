import { IsIn, IsUUID } from 'class-validator';

export class CheckoutDto {
  @IsUUID()
  planId!: string;

  @IsIn(['MONTHLY', 'ANNUAL'])
  interval!: 'MONTHLY' | 'ANNUAL';
}
