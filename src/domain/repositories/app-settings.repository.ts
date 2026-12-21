export interface AppAppearance {
  brandColor: string | null;
  updatedAt?: Date;
}

export interface IAppSettingsRepository {
  getAppearance(): Promise<AppAppearance>;
  setBrandColor(color: string | null): Promise<AppAppearance>;
}

export const APP_SETTINGS_REPOSITORY = 'APP_SETTINGS_REPOSITORY';
