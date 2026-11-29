import { IsIn, IsOptional, IsEmail, IsString, MinLength, MaxLength } from 'class-validator';

export class RegisterDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72) // bcrypt input limit
  password!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  /** UI + transactional email language. Defaults to ar. */
  @IsOptional()
  @IsIn(['ar', 'en', 'fr'])
  locale?: string;
}

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password!: string;
}

export class TwoFactorLoginDto {
  @IsString()
  @MinLength(16)
  @MaxLength(128)
  twoFactorToken!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(8)
  code!: string;
}

export class RefreshDto {
  @IsString()
  refreshToken!: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  email!: string;
}

export class ResetPasswordDto {
  @IsString()
  token!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  newPassword!: string;
}

export class VerifyEmailDto {
  @IsString()
  token!: string;
}
