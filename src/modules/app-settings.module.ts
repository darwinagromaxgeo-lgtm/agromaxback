import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppSettingsDocument, AppSettingsSchema } from '../infrastructure/database/mongodb/schemas/app-settings.schema';
import { MongoAppSettingsRepository } from '../infrastructure/database/mongodb/repositories/mongo-app-settings.repository';
import { APP_SETTINGS_REPOSITORY } from '../domain/repositories/app-settings.repository';
import { AppAppearanceUseCase } from '../application/use-cases/app-settings/app-appearance.use-case';
import { PurchasePricingSettingsUseCase } from '../application/use-cases/app-settings/purchase-pricing-settings.use-case';
import { AppSettingsController } from '../presentation/controllers/app-settings.controller';

@Module({
  imports: [MongooseModule.forFeature([{ name: AppSettingsDocument.name, schema: AppSettingsSchema }])],
  controllers: [AppSettingsController],
  providers: [
    { provide: APP_SETTINGS_REPOSITORY, useClass: MongoAppSettingsRepository },
    AppAppearanceUseCase,
    PurchasePricingSettingsUseCase,
  ],
  exports: [APP_SETTINGS_REPOSITORY],
})
export class AppSettingsModule {}
