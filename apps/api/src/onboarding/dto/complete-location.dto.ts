import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsNumber,
  IsEnum,
  ValidateIf,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum ServiceAreaDto {
  SAME_CITY = 'SAME_CITY',
  NEARBY_STATES = 'NEARBY_STATES',
  NATIONWIDE = 'NATIONWIDE',
}

export enum FulfillmentModeDto {
  PICKUP_ONLY = 'PICKUP_ONLY',
  DELIVERY_ONLY = 'DELIVERY_ONLY',
  BOTH = 'BOTH',
}

export enum DeliveryTimeDto {
  SAME_DAY = 'SAME_DAY',
  NEXT_DAY = 'NEXT_DAY',
  TWO_TO_THREE_DAYS = 'TWO_TO_THREE_DAYS',
  FOUR_TO_SEVEN_DAYS = 'FOUR_TO_SEVEN_DAYS',
  MORE_THAN_ONE_WEEK = 'MORE_THAN_ONE_WEEK',
}

export class CompleteLocationDto {
  @IsString()
  @IsOptional()
  location_id?: string;

  @IsString()
  @IsOptional()
  @MaxLength(120)
  region?: string;

  @IsString()
  @IsOptional()
  @MaxLength(120)
  city?: string;

  @IsString()
  @IsOptional()
  @MaxLength(250)
  address?: string;

  @IsString()
  @IsOptional()
  @MaxLength(160)
  area?: string;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  latitude?: number;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  longitude?: number;

  @IsEnum(FulfillmentModeDto, { message: 'Choose pickup, delivery, or both' })
  @IsNotEmpty({ message: 'Choose pickup, delivery, or both' })
  fulfillment_mode: FulfillmentModeDto;

  @ValidateIf((dto) => dto.fulfillment_mode !== FulfillmentModeDto.PICKUP_ONLY)
  @IsEnum(ServiceAreaDto, { message: 'Invalid service area' })
  @IsNotEmpty({ message: 'Service area is required' })
  service_area?: ServiceAreaDto;

  @ValidateIf((dto) => dto.fulfillment_mode !== FulfillmentModeDto.PICKUP_ONLY)
  @IsEnum(DeliveryTimeDto, { message: 'Invalid delivery time' })
  @IsNotEmpty({ message: 'Average delivery time is required' })
  avg_delivery_time?: DeliveryTimeDto;
}
