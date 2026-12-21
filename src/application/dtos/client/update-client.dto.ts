import { IsString, IsOptional, IsEmail, IsBoolean, IsNumber, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export class UpdateClientDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() documentNumber?: string;
  @IsOptional() @IsString() phone?: string;
  // An empty string clears the stored email.
  @IsOptional() @ValidateIf((_, value) => value !== '') @IsEmail() email?: string;
  @IsOptional() @IsString() address?: string;
  /** Distrito: código de ubigeo INEI/SUNAT de 6 dígitos. Vacío lo borra. */
  @IsOptional() @ValidateIf((_, value) => value !== '') @Matches(/^\d{6}$/, { message: 'El distrito debe ser un código de ubigeo de 6 dígitos' }) ubigeo?: string;
  /** Caserío o centro poblado. */
  @IsOptional() @IsString() @MaxLength(120) hamlet?: string;
  /** Deuda máxima en soles. 0 = sin límite. Solo lo asigna un administrador. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }, { message: 'El límite de crédito debe ser un monto con hasta dos decimales' }) @Min(0) @Max(10_000_000) creditLimit?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
