import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export const CATALOG_REASONS = ['PRICE', 'TAX', 'UNIT', 'CATEGORY', 'REVIEW'] as const;
export type CatalogReason = typeof CATALOG_REASONS[number];

export class ReviewProductCatalogDto {
  @IsMongoId() companyId: string;
  @IsMongoId() priceTierId: string;
  @IsOptional() @IsIn(CATALOG_REASONS) reason?: CatalogReason;
  @IsOptional() @IsIn(['PENDING', 'ALL']) status?: 'PENDING' | 'ALL';
  @IsOptional() @IsIn(['EMPTY', 'AVAILABLE']) availability?: 'EMPTY' | 'AVAILABLE';
  @IsOptional() @IsString() @MaxLength(160) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
}

export class CompleteProductCatalogDto {
  @IsMongoId() branchId: string;
  @IsMongoId() companyId: string;
  @IsMongoId() priceTierId: string;
  @ValidateIf((_, value) => value !== null) @IsDateString() expectedUpdatedAt: string | null;
  @ValidateIf((_, value) => value !== undefined) @IsMongoId() categoryId?: string;
  @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(80) unit?: string;
  @ValidateIf((_, value) => value !== undefined) @IsIn(['GRAVADO', 'EXONERADO', 'INAFECTO', 'PENDIENTE']) taxType?: string;
  @ValidateIf((_, value) => value !== undefined) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(1e9) price?: number;
}

export class CatalogProductParams {
  @IsMongoId() id: string;
}
