import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class DespatchPlaceDto {
  @Matches(/^\d{6}$/, { message: 'El ubigeo tiene 6 dígitos' }) ubigeo: string;
  @IsString() @MaxLength(500) address: string;
}

export class DespatchDriverDto {
  @IsIn(['1', '4', '7']) documentType: string;
  @Matches(/^[A-Z0-9]{8,15}$/, { message: 'Documento del conductor no válido' }) documentNumber: string;
  @IsString() @MaxLength(250) firstName: string;
  @IsString() @MaxLength(250) lastName: string;
  @Matches(/^[A-Z0-9]{9,10}$/, { message: 'La licencia de conducir tiene 9 o 10 caracteres, sin guiones' }) license: string;
}

export class DespatchCarrierDto {
  @Matches(/^(10|15|16|17|20)\d{9}$/, { message: 'RUC del transportista no válido' }) ruc: string;
  @IsString() @MaxLength(250) name: string;
  @IsOptional() @Matches(/^[A-Z0-9]{1,20}$/, { message: 'Registro MTC no válido' }) mtc?: string;
}

export class DespatchItemDto {
  @IsOptional() @IsMongoId() productId?: string;
  @IsString() @MaxLength(500) description: string;
  @IsString() @MaxLength(20) unit: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) quantity: number;
}

export class CreateDespatchGuideDto {
  @IsMongoId() purchaseId: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Fecha de traslado no válida' }) transferDate?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Fecha de entrega al transportista no válida' }) carrierDeliveryDate?: string;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) @Max(9999999) grossWeight: number;
  @IsIn(['KGM', 'TNE']) weightUnit: string;
  @IsOptional() @IsInt() @Min(1) @Max(999999) packages?: number;
  @ValidateNested() @Type(() => DespatchPlaceDto) departure: DespatchPlaceDto;
  @ValidateNested() @Type(() => DespatchPlaceDto) arrival: DespatchPlaceDto;
  @IsIn(['01', '02']) transportMode: string;
  @IsOptional() @IsBoolean() lightVehicle?: boolean;
  @IsOptional() @ValidateNested() @Type(() => DespatchCarrierDto) carrier?: DespatchCarrierDto;
  @IsOptional() @Matches(/^[A-Z0-9]{6,8}$/, { message: 'La placa va sin guion (6 a 8 caracteres)' }) vehiclePlate?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(3) @ValidateNested({ each: true }) @Type(() => DespatchDriverDto) drivers?: DespatchDriverDto[];
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => DespatchItemDto) items: DespatchItemDto[];
  @IsOptional() @IsString() @MaxLength(250) observation?: string;
}
