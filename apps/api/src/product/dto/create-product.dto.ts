import {
  IsString,
  IsNotEmpty,
  IsNumberString,
  IsOptional,
  IsArray,
  IsBooleanString,
} from 'class-validator';

export class CreateProductDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  currency?: string;

  @IsString()
  @IsNotEmpty()
  condition: string;

  @IsNumberString()
  @IsOptional()
  quantity_available?: string;

  @IsString()
  @IsOptional()
  status?: string;

  @IsNumberString()
  @IsNotEmpty()
  price: string;

  @IsNumberString()
  @IsOptional()
  original_price?: string;

  @IsString()
  @IsNotEmpty()
  category: string;

  @IsString()
  @IsOptional()
  category_id?: string;

  @IsOptional()
  @IsString()
  variants?: string;

  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsBooleanString()
  is_featured?: string;

  @IsString()
  @IsOptional()
  brand?: string;

  @IsOptional()
  attributes?: string; // Will be parsed in service if sent as string

  @IsString()
  @IsOptional()
  source_url?: string;

  @IsString()
  @IsOptional()
  source_platform?: string;

  @IsString()
  @IsOptional()
  source_external_id?: string;
}
