import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';
import { applyBranchScope } from '../branch-scope.plugin';

@Schema({ _id: false })
export class PurchaseOrderItemSubdoc {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ProductDocument', required: true }) product: Types.ObjectId;
  @Prop({ required: true }) productName: string;
  @Prop() unit?: string;
  @Prop({ type: String, enum: ['GRAVADO', 'EXONERADO', 'INAFECTO'], default: 'GRAVADO' }) taxType: string;
  @Prop({ required: true, min: 0.001 }) quantity: number;
  @Prop({ required: true, min: 0 }) unitPriceSinIgv: number;
  @Prop({ required: true, min: 0 }) unitPriceConIgv: number;
  @Prop({ required: true, min: 0 }) subtotal: number;
  @Prop({ required: true, min: 0 }) igv: number;
  @Prop({ required: true, min: 0 }) total: number;
}
export const PurchaseOrderItemSubdocSchema = SchemaFactory.createForClass(PurchaseOrderItemSubdoc);

@Schema({ timestamps: true, collection: 'purchase_orders' })
export class PurchaseOrderDocument {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'BranchDocument', required: true }) branch: Types.ObjectId;
  @Prop({ required: true, default: 'OC' }) series: string;
  @Prop({ required: true }) number: number;
  @Prop({ required: true }) orderNumber: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'CompanyDocument', required: true }) company: Types.ObjectId;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'SupplierDocument' }) supplierId?: Types.ObjectId;
  @Prop({ required: true, trim: true }) supplier: string;
  @Prop({ trim: true }) supplierRuc?: string;
  @Prop({ trim: true }) supplierContact?: string;
  @Prop({ trim: true }) supplierPhone?: string;
  @Prop({ trim: true }) supplierEmail?: string;
  @Prop({ type: Date, required: true }) issueDate: Date;
  @Prop({ type: Date }) quotationValidUntil?: Date;
  @Prop({ type: Date }) expectedDeliveryDate?: Date;
  @Prop({ type: String, enum: ['PEN', 'USD'], default: 'PEN' }) currency: string;
  @Prop() exchangeRate?: number;
  @Prop({ default: false }) priceIncludesIgv: boolean;
  @Prop({ trim: true }) deliveryPlace?: string;
  @Prop({ trim: true }) deliveryAddress?: string;
  @Prop({ trim: true }) transport?: string;
  @Prop({ trim: true }) transportRuc?: string;
  @Prop({ trim: true }) transportAddress?: string;
  @Prop({ type: String, enum: ['CONTADO', 'CREDITO', 'LETRA'], default: 'CONTADO' }) paymentForm: string;
  @Prop() creditDays?: number;
  @Prop({ trim: true }) requestedBy?: string;
  @Prop() notes?: string;
  @Prop({ type: [PurchaseOrderItemSubdocSchema], required: true }) items: PurchaseOrderItemSubdoc[];
  @Prop({ required: true }) subtotal: number;
  @Prop({ required: true }) igv: number;
  @Prop({ required: true }) total: number;
  @Prop({ type: String, enum: ['PENDING', 'APPROVED', 'CANCELLED', 'CONVERTED'], default: 'PENDING' }) status: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'UserDocument' }) approvedBy?: Types.ObjectId;
  @Prop({ type: Date }) approvedAt?: Date;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'UserDocument' }) cancelledBy?: Types.ObjectId;
  @Prop({ type: Date }) cancelledAt?: Date;
  @Prop() cancelReason?: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PurchaseDocument' }) convertedPurchaseId?: Types.ObjectId;
  @Prop({ type: Date }) convertedAt?: Date;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'UserDocument' }) createdBy?: Types.ObjectId;
}
export type PurchaseOrderDoc = PurchaseOrderDocument & Document;
export const PurchaseOrderSchema = SchemaFactory.createForClass(PurchaseOrderDocument);
applyBranchScope(PurchaseOrderSchema);
PurchaseOrderSchema.index({ branch: 1, series: 1, number: 1 }, { unique: true });
PurchaseOrderSchema.index({ branch: 1, status: 1, issueDate: -1 });

/** Per-branch correlative for purchase orders (atomic $inc, like quotes). */
@Schema({ collection: 'purchase_order_counters' })
export class PurchaseOrderCounterDocument {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'BranchDocument', required: true }) branch: Types.ObjectId;
  @Prop({ required: true }) series: string;
  @Prop({ required: true, default: 0 }) seq: number;
}
export type PurchaseOrderCounterDoc = PurchaseOrderCounterDocument & Document;
export const PurchaseOrderCounterSchema = SchemaFactory.createForClass(PurchaseOrderCounterDocument);
applyBranchScope(PurchaseOrderCounterSchema);
PurchaseOrderCounterSchema.index({ branch: 1, series: 1 }, { unique: true });
