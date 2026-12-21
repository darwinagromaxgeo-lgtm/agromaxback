import { Type } from 'class-transformer';
import {
  ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString,
  Matches, Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';

export class PurchaseOrderItemDto {
  @IsMongoId({ message: 'Elige un producto del catálogo' }) productId: string;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001, { message: 'La cantidad debe ser mayor a cero' }) quantity: number;
  /** Unit price as typed: with IGV when the order's priceIncludesIgv is true, without it otherwise. */
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) unitPrice: number;
  @IsOptional() @IsIn(['GRAVADO', 'EXONERADO', 'INAFECTO']) taxType?: 'GRAVADO' | 'EXONERADO' | 'INAFECTO';
}

const optionalText = (max = 200) => [IsOptional(), IsString(), MaxLength(max)];
const apply = (...decorators: PropertyDecorator[]) => (target: object, key: string | symbol) => decorators.forEach((d) => d(target, key));

export class SavePurchaseOrderDto {
  @IsMongoId({ message: 'Elige la empresa que compra' }) companyId: string;
  @IsOptional() @IsMongoId() supplierId?: string;
  @IsString() @MaxLength(200) supplier: string;
  @IsOptional() @ValidateIf((_, v) => v !== '') @Matches(/^\d{11}$/, { message: 'El RUC del proveedor debe tener 11 dígitos' }) supplierRuc?: string;
  @apply(...optionalText(120)) supplierContact?: string;
  @apply(...optionalText(40)) supplierPhone?: string;
  @IsOptional() @ValidateIf((_, v) => v !== '') @IsEmail({}, { message: 'Correo del proveedor no válido' }) supplierEmail?: string;
  @IsDateString() issueDate: string;
  @IsOptional() @ValidateIf((_, v) => v !== '') @IsDateString() quotationValidUntil?: string;
  @IsOptional() @ValidateIf((_, v) => v !== '') @IsDateString() expectedDeliveryDate?: string;
  @IsOptional() @IsIn(['PEN', 'USD']) currency?: 'PEN' | 'USD';
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) exchangeRate?: number;
  @IsOptional() @IsBoolean() priceIncludesIgv?: boolean;
  @apply(...optionalText(120)) deliveryPlace?: string;
  @apply(...optionalText(250)) deliveryAddress?: string;
  @apply(...optionalText(120)) transport?: string;
  @IsOptional() @ValidateIf((_, v) => v !== '') @Matches(/^\d{11}$/, { message: 'El RUC del transportista debe tener 11 dígitos' }) transportRuc?: string;
  @apply(...optionalText(250)) transportAddress?: string;
  @IsOptional() @IsIn(['CONTADO', 'CREDITO', 'LETRA']) paymentForm?: 'CONTADO' | 'CREDITO' | 'LETRA';
  @IsOptional() @IsInt() @Min(1) @Max(365) creditDays?: number;
  @apply(...optionalText(120)) requestedBy?: string;
  @apply(...optionalText(1000)) notes?: string;
  @IsArray() @ArrayMinSize(1, { message: 'Agrega al menos un producto' }) @ValidateNested({ each: true }) @Type(() => PurchaseOrderItemDto)
  items: PurchaseOrderItemDto[];
}

export class FilterPurchaseOrderDto {
  @IsOptional() @IsIn(['PENDING', 'APPROVED', 'CANCELLED', 'CONVERTED']) status?: 'PENDING' | 'APPROVED' | 'CANCELLED' | 'CONVERTED';
  @IsOptional() @IsString() @MaxLength(80) search?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class CancelPurchaseOrderDto {
  @IsString() @MaxLength(300) reason: string;
}
