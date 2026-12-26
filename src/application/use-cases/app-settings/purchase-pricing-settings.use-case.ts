import { Inject, Injectable } from '@nestjs/common';
import { APP_SETTINGS_REPOSITORY, IAppSettingsRepository, PurchasePriceRounding } from '../../../domain/repositories/app-settings.repository';

@Injectable()
export class PurchasePricingSettingsUseCase {
  constructor(@Inject(APP_SETTINGS_REPOSITORY) private readonly settings: IAppSettingsRepository) {}

  get() { return this.settings.getPurchasePricing(); }

  setRounding(rounding: PurchasePriceRounding) { return this.settings.setPurchasePriceRounding(rounding); }
}
