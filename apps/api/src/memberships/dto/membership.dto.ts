import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export const STAFF_ROLES = ['MANAGER', 'CASHIER', 'KITCHEN', 'COURIER'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export class InviteStaffDto {
  @IsEmail()
  email!: string;

  @IsIn(STAFF_ROLES as unknown as string[])
  role!: StaffRole;
}

export class AcceptInviteDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;
}

export class ClaimInviteDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token!: string;
}

export class InviteTokenQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  token?: string;
}
