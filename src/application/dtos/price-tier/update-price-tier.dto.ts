import { IsString, IsOptional, IsNumber, IsBoolean, Min } from 'class-validator';

export class UpdatePriceTierDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsNumber() priority?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) purchaseMarkupPercent?: number;
}
