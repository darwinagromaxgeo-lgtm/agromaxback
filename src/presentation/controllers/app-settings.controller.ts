import { Body, Controller, Delete, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppAppearanceUseCase } from '../../application/use-cases/app-settings/app-appearance.use-case';
import { SetBrandColorDto } from '../../application/dtos/app-settings/set-brand-color.dto';

@ApiTags('Settings')
@ApiBearerAuth('JWT')
@Controller('settings')
export class AppSettingsController {
  constructor(private readonly appearance: AppAppearanceUseCase) {}

  /** The login screen is themed too, so the appearance is readable without a session. */
  @Public()
  @Get('appearance')
  @ApiOperation({ summary: 'Apariencia del sistema (color principal)' })
  get() { return this.appearance.get(); }

  @Roles('ADMIN')
  @Put('appearance/brand-color')
  @ApiOperation({ summary: 'Cambiar el color principal del sistema' })
  setBrandColor(@Body() dto: SetBrandColorDto) { return this.appearance.setBrandColor(dto.brandColor); }

  @Roles('ADMIN')
  @Delete('appearance/brand-color')
  @ApiOperation({ summary: 'Volver al color original' })
  resetBrandColor() { return this.appearance.setBrandColor(null); }
}
