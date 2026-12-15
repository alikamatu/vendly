import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class GuestCheckoutItemDto {
  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsOptional()
  @IsString()
  variantId?: string | null;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(999)
  quantity: number;

  /**
   * Optional client-displayed unit price; if provided and different from the
   * authoritative database price, the request is rejected with PRICE_MISMATCH.
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  expectedUnitPrice?: number;
}

export class GuestCheckoutDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  cartRef?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => GuestCheckoutItemDto)
  items: GuestCheckoutItemDto[];

  @IsString()
  @IsNotEmpty()
  contactPhone: string;

  @IsString()
  @IsNotEmpty()
  walletPhone: string;

  @IsString()
  @IsIn(['mtn', 'vod', 'atl'], {
    message: 'Choose a Mobile Money network: MTN, Telecel, or AirtelTigo.',
  })
  network: 'mtn' | 'vod' | 'atl';

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsString()
  @IsIn(['PICKUP', 'DELIVERY'])
  deliveryMethod: 'PICKUP' | 'DELIVERY';

  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  deliveryLocation: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  deliveryNotes?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Enter a valid email address or leave it blank.' })
  email?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  buyerLatitude?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  buyerLongitude?: number;

  /**
   * Optional client-computed total; if supplied and different from server total,
   * rejected with PRICE_MISMATCH.
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  expectedTotal?: number;

  /** Optional invisible CAPTCHA token required only after abuse velocity threshold. */
  @IsOptional()
  @IsString()
  captchaToken?: string;

  /**
   * Optional buyer Escrow Protection toggle (defaults to true).
   * When true a 2% escrow protection fee is added to the buyer's total.
   */
  @IsOptional()
  @IsBoolean()
  escrowEnabled?: boolean;
}
