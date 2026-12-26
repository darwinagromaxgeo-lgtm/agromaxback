import { Body, Controller, Delete, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AccountingRead } from '../../common/decorators/accounting-access.decorator';
import { SellerAccess } from '../../common/decorators/seller-access.decorator';
import { AppAppearanceUseCase } from '../../application/use-cases/app-settings/app-appearance.use-case';
import { PurchasePricingSettingsUseCase } from '../../application/use-cases/app-settings/purchase-pricing-settings.use-case';
import { SetBrandColorDto } from '../../application/dtos/app-settings/set-brand-color.dto';
import { SetPurchasePriceRoundingDto } from '../../application/dtos/app-settings/set-purchase-price-rounding.dto';

@ApiTags('Settings')
@ApiBearerAuth('JWT')
@Controller('settings')
export class AppSettingsController {
  constructor(
    private readonly appearance: AppAppearanceUseCase,
    private readonly purchasePricing: PurchasePricingSettingsUseCase,
  ) {}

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

  @AccountingRead()
  @SellerAccess()
  @Get('purchase-pricing')
  @ApiOperation({ summary: 'Consultar el redondeo de precios sugeridos en compras' })
  getPurchasePricing() { return this.purchasePricing.get(); }

  @Roles('ADMIN')
  @Put('purchase-pricing')
  @ApiOperation({ summary: 'Configurar el redondeo de precios sugeridos en compras' })
  setPurchasePriceRounding(@Body() dto: SetPurchasePriceRoundingDto) { return this.purchasePricing.setRounding(dto.rounding); }
}
