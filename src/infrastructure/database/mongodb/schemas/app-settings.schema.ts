import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

/** System-wide preferences. A single document, identified by `key: 'app'`. */
@Schema({ timestamps: true, collection: 'app_settings' })
export class AppSettingsDocument {
  @Prop({ required: true, unique: true, default: 'app' })
  key: string;

  /** Main color of the interface, `#rrggbb`. Missing means the default Agromax green. */
  @Prop()
  brandColor?: string;
}

export type AppSettingsDoc = AppSettingsDocument & Document;
export const AppSettingsSchema = SchemaFactory.createForClass(AppSettingsDocument);
