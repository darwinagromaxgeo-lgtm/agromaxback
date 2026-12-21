import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { APP_SETTINGS_REPOSITORY, IAppSettingsRepository } from '../../../domain/repositories/app-settings.repository';

/** White text sits on the brand color (top bar, buttons): it needs at least this contrast (WCAG AA). */
export const MIN_BRAND_CONTRAST = 4.5;

export function contrastWithWhite(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return 1.05 / (luminance + 0.05);
}

@Injectable()
export class AppAppearanceUseCase {
  constructor(@Inject(APP_SETTINGS_REPOSITORY) private readonly settings: IAppSettingsRepository) {}

  get() { return this.settings.getAppearance(); }

  async setBrandColor(color: string | null) {
    const normalized = color ? color.toLowerCase() : null;
    if (normalized && contrastWithWhite(normalized) < MIN_BRAND_CONTRAST) {
      throw new BadRequestException('Ese color es muy claro: el texto blanco no se leería. Elige un tono más oscuro');
    }
    return this.settings.setBrandColor(normalized);
  }
}
