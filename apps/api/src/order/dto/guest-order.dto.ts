import {
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';

export class GuestConfirmDeliveryDto {
  @IsString()
  @IsNotEmpty()
  @Length(6, 6, { message: 'Enter the 6-digit verification code.' })
  otpCode: string;
}

export class GuestOpenDisputeDto {
  @IsString()
  @IsNotEmpty()
  @Length(6, 6, { message: 'Enter the 6-digit verification code.' })
  otpCode: string;

  @IsString()
  @IsIn(['DAMAGED', 'WRONG_ITEM', 'NOT_AS_DESCRIBED', 'DEFECTIVE', 'OTHER'])
  reason: 'DAMAGED' | 'WRONG_ITEM' | 'NOT_AS_DESCRIBED' | 'DEFECTIVE' | 'OTHER';

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  description: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  photo_urls?: string[];
}
