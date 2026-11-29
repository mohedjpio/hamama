import { IsEmail, IsEnum } from 'class-validator';
import { RestaurantRole } from '@prisma/client';

export class AddMemberDto {
  @IsEmail()
  email!: string;

  @IsEnum(RestaurantRole)
  role!: RestaurantRole;
}

export class UpdateMemberRoleDto {
  @IsEnum(RestaurantRole)
  role!: RestaurantRole;
}
