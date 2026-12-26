import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AppAppearance, IAppSettingsRepository, PurchasePriceRounding, PurchasePricingSettings } from '../../../../domain/repositories/app-settings.repository';
import { AppSettingsDoc, AppSettingsDocument } from '../schemas/app-settings.schema';

const KEY = 'app';

@Injectable()
export class MongoAppSettingsRepository implements IAppSettingsRepository {
  constructor(@InjectModel(AppSettingsDocument.name) private readonly model: Model<AppSettingsDoc>) {}

  async getAppearance(): Promise<AppAppearance> {
    const doc: any = await this.model.findOne({ key: KEY }).lean().exec();
    return this.toAppearance(doc);
  }

  async setBrandColor(color: string | null): Promise<AppAppearance> {
    const update = color ? { $set: { brandColor: color } } : { $unset: { brandColor: 1 } };
    const doc: any = await this.model.findOneAndUpdate({ key: KEY }, { ...update, $setOnInsert: { key: KEY } }, { upsert: true, new: true }).lean().exec();
    return this.toAppearance(doc);
  }

  async getPurchasePricing(): Promise<PurchasePricingSettings> {
    const doc = await this.model.findOne({ key: KEY }).lean().exec();
    return { rounding: doc?.purchasePriceRounding ?? PurchasePriceRounding.EXACT };
  }

  async setPurchasePriceRounding(rounding: PurchasePriceRounding): Promise<PurchasePricingSettings> {
    await this.model.updateOne({ key: KEY }, {
      $set: { purchasePriceRounding: rounding },
      $setOnInsert: { key: KEY },
    }, { upsert: true }).exec();
    return { rounding };
  }

  private toAppearance(doc: any): AppAppearance {
    return { brandColor: doc?.brandColor ?? null, updatedAt: doc?.updatedAt };
  }
}
