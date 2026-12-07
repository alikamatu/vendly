import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';

export class RequestClaimOtpDto {
  @IsUUID()
  paymentId: string;

  @IsString()
  @IsNotEmpty()
  paymentToken: string;
}

export class ClaimGuestAccountDto {
  @IsUUID()
  paymentId: string;

  @IsString()
  @IsNotEmpty()
  paymentToken: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  fullName?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Enter a valid email address or leave it blank.' })
  email?: string;

  @IsOptional()
  @IsString()
  @Length(6, 6, { message: 'Enter the 6-digit verification code.' })
  otpCode?: string;
}

export class CheckPhoneDto {
  @IsString()
  @IsNotEmpty()
  phone: string;
}

export class RequestPhoneLoginOtpDto {
  @IsString()
  @IsNotEmpty()
  phone: string;
}

export class VerifyPhoneLoginOtpDto {
  @IsString()
  @IsNotEmpty()
  phone: string;

  @IsString()
  @IsNotEmpty()
  @Length(6, 6, { message: 'Enter the 6-digit verification code.' })
  code: string;
}
