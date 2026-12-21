import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AppAppearance, IAppSettingsRepository } from '../../../../domain/repositories/app-settings.repository';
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

  private toAppearance(doc: any): AppAppearance {
    return { brandColor: doc?.brandColor ?? null, updatedAt: doc?.updatedAt };
  }
}
