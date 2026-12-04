import {
  IsBoolean,
  IsDateString,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class UpdateShopStatusDto {
  @IsBoolean()
  is_shop_open: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  shop_closed_message?: string | null;

  @IsOptional()
  @IsDateString()
  shop_reopens_at?: string | null;
}
