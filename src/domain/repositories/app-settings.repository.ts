export interface AppAppearance {
  brandColor: string | null;
  updatedAt?: Date;
}

export enum PurchasePriceRounding {
  EXACT = 'EXACT',
  DOWN = 'DOWN',
  UP = 'UP',
}

export interface PurchasePricingSettings {
  rounding: PurchasePriceRounding;
}

export interface IAppSettingsRepository {
  getAppearance(): Promise<AppAppearance>;
  setBrandColor(color: string | null): Promise<AppAppearance>;
  getPurchasePricing(): Promise<PurchasePricingSettings>;
  setPurchasePriceRounding(rounding: PurchasePriceRounding): Promise<PurchasePricingSettings>;
}

export const APP_SETTINGS_REPOSITORY = 'APP_SETTINGS_REPOSITORY';
