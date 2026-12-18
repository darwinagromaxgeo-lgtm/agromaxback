import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';
import { applyBranchScope } from '../branch-scope.plugin';

/** Guía de remisión remitente. The payload sent to the billing service is kept as issued. */
@Schema({ timestamps: true, collection: 'despatch_guides' })
export class DespatchGuideDocument {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'BranchDocument', required: true }) branch: Types.ObjectId;
  @Prop({ required: true }) issuerRuc: string;
  @Prop({ required: true, enum: ['production', 'simulation'] }) environment: string;
  @Prop({ required: true }) series: string;
  @Prop({ required: true }) number: number;
  @Prop({ required: true, enum: ['SENDING', 'PENDING', 'ACCEPTED', 'REJECTED', 'UNKNOWN', 'SIMULATED'] }) status: string;
  @Prop({ required: true }) reasonCode: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PurchaseDocument' }) purchase?: Types.ObjectId;
  @Prop() supplierName?: string;
  @Prop() supplierRuc?: string;
  @Prop() relatedDocument?: string;
  @Prop({ required: true }) transferDate: string;
  @Prop({ required: true }) transportMode: string;
  @Prop({ type: MongooseSchema.Types.Mixed, required: true }) payload: Record<string, any>;
  @Prop() issuedAt?: Date;
  @Prop() ticket?: string;
  @Prop() sunatCode?: string;
  @Prop() sunatDescription?: string;
  @Prop() pdfBase64?: string;
  @Prop() xmlBase64?: string;
  @Prop() cdrBase64?: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'UserDocument' }) createdBy?: Types.ObjectId;
}

export type DespatchGuideDoc = DespatchGuideDocument & Document;
export const DespatchGuideSchema = SchemaFactory.createForClass(DespatchGuideDocument);
applyBranchScope(DespatchGuideSchema);
DespatchGuideSchema.index({ issuerRuc: 1, environment: 1, series: 1, number: 1 }, { unique: true });
DespatchGuideSchema.index({ branch: 1, createdAt: -1 });
DespatchGuideSchema.index({ purchase: 1 });
