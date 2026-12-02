import { IsString, IsOptional, IsArray, ValidateNested, IsNumber, Min, IsIn, IsBoolean, ValidateIf, IsMongoId, IsNotEmpty, MaxLength } from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { IgvTaxType } from '../../../domain/enums';

export class ActiveIngredientItemDto {
  @IsString() name: string;
  @IsOptional() @IsString() concentration?: string;
}

export class ProductPriceDto {
  @IsString()
  priceTierId: string;

  @IsOptional()
  @IsString()
  companyId?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsNumber()
  price: number;
}

export class InitialStockDto {
  @IsMongoId()
  companyId: string;

  @IsNumber()
  @Min(0)
  quantity: number;
}

export class CreateProductDto {
  @IsOptional() @IsString() @MaxLength(100)
  presentation?: string;
  @Transform(({ obj, key }) => obj[key])
  @ValidateIf((_, value) => value !== undefined) @IsBoolean()
  saveAsPending?: boolean;

  @ValidateIf((_, value) => value !== undefined) @IsMongoId()
  branchId?: string;

  @Transform(({ obj, key }) => obj[key])
  @ValidateIf((_, value) => value !== undefined) @IsBoolean()
  billingEnabled?: boolean;
  @Transform(({ value }) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value)
  @IsString() @IsNotEmpty() @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @ValidateIf((dto, value) => dto.saveAsPending !== true || value !== undefined)
  @IsMongoId()
  categoryId?: string;

  @ValidateIf((dto, value) => dto.saveAsPending !== true || value !== undefined)
  @IsString() @IsNotEmpty()
  unit?: string;

  @IsOptional()
  @IsString()
  activeIngredient?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ActiveIngredientItemDto)
  activeIngredients?: ActiveIngredientItemDto[];

  @IsOptional()
  @IsIn([...Object.values(IgvTaxType), 'PENDIENTE'])
  taxType?: IgvTaxType | 'PENDIENTE';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductPriceDto)
  prices?: ProductPriceDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InitialStockDto)
  initialStocks?: InitialStockDto[];

  @IsOptional()
  @IsBoolean()
  tracksLot?: boolean;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  locations?: string[];

  @IsOptional() @IsString() supplier?: string;
  @IsOptional() @IsString() control?: string;
  @IsOptional() @IsString() cultivo?: string;
  @IsOptional() @IsString() dosis?: string;
}
