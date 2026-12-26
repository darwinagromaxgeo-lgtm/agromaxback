import { IsEnum } from 'class-validator';
import { PurchasePriceRounding } from '../../../domain/repositories/app-settings.repository';

export class SetPurchasePriceRoundingDto {
  @IsEnum(PurchasePriceRounding)
  rounding: PurchasePriceRounding;
}
