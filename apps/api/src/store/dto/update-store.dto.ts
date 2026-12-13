import {
  IsString,
  IsOptional,
  MaxLength,
  IsUrl,
  IsNumber,
  IsArray,
} from 'class-validator';

export class UpdateStoreDto {
  @IsString()
  @IsOptional()
  @MaxLength(50)
  store_name?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  store_link?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  bio?: string;

  @IsString()
  @IsOptional()
  whatsapp_number?: string;

  @IsUrl()
  @IsOptional()
  logo_url?: string;

  @IsString()
  @IsOptional()
  location?: string;

  @IsString()
  @IsOptional()
  delivery_policies?: string;

  @IsString()
  @IsOptional()
  business_hours?: string;

  @IsOptional()
  social_links?: any;

  @IsString()
  @IsOptional()
  bank_name?: string;

  @IsString()
  @IsOptional()
  bank_code?: string;

  @IsString()
  @IsOptional()
  account_number?: string;

  @IsString()
  @IsOptional()
  location_id?: any;

  @IsOptional()
  latitude?: string | number;

  @IsOptional()
  longitude?: string | number;

  @IsString()
  @IsOptional()
  area?: string;

  @IsString()
  @IsOptional()
  region?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsOptional()
  accepted_payment_methods?: any;

  @IsString()
  @IsOptional()
  payment_timing?: any;

  @IsString()
  @IsOptional()
  service_area?: any;

  @IsString()
  @IsOptional()
  fulfillment_mode?: string;

  @IsString()
  @IsOptional()
  avg_delivery_time?: any;

  @IsOptional()
  delivery_free?: any;

  @IsOptional()
  delivery_bands?: any;
}
