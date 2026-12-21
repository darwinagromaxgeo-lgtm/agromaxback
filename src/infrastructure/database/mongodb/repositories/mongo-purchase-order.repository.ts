import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { IPurchaseOrderRepository, PurchaseOrderFilter } from '../../../../domain/repositories/purchase-order.repository';
import { PurchaseOrderEntity, PurchaseOrderStatus } from '../../../../domain/entities/purchase-order.entity';
import {
  PurchaseOrderCounterDoc, PurchaseOrderCounterDocument, PurchaseOrderDoc, PurchaseOrderDocument,
} from '../schemas/purchase-order.schema';

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const objectId = (id?: string) => (id ? new Types.ObjectId(id) : undefined);
const POPULATE = [
  { path: 'approvedBy', select: 'fullName' },
  { path: 'createdBy', select: 'fullName' },
];

@Injectable()
export class MongoPurchaseOrderRepository implements IPurchaseOrderRepository {
  constructor(
    @InjectModel(PurchaseOrderDocument.name) private readonly model: Model<PurchaseOrderDoc>,
    @InjectModel(PurchaseOrderCounterDocument.name) private readonly counterModel: Model<PurchaseOrderCounterDoc>,
  ) {}

  async nextNumber(series: string, branchId: string): Promise<number> {
    const doc = await this.counterModel.findOneAndUpdate(
      { series, branch: new Types.ObjectId(branchId) },
      { $inc: { seq: 1 } },
      { new: true, upsert: true },
    ).lean().exec();
    return doc!.seq;
  }

  async create(order: PurchaseOrderEntity): Promise<PurchaseOrderEntity> {
    const created = await this.model.create(this.toDocument(order));
    return (await this.findById(created._id.toString()))!;
  }

  async findAll(filter: PurchaseOrderFilter, page = 1, limit = 20) {
    const query: Record<string, any> = {};
    if (filter.status) query.status = filter.status;
    if (filter.search?.trim()) {
      const pattern = new RegExp(escapeRegex(filter.search.trim()), 'i');
      query.$or = [{ orderNumber: pattern }, { supplier: pattern }, { supplierRuc: pattern }];
    }
    if (filter.startDate || filter.endDate) {
      query.issueDate = {};
      if (filter.startDate) query.issueDate.$gte = filter.startDate;
      if (filter.endDate) query.issueDate.$lte = filter.endDate;
    }
    const [docs, total] = await Promise.all([
      this.model.find(query).sort({ issueDate: -1, number: -1 }).skip((page - 1) * limit).limit(limit).populate(POPULATE).lean().exec(),
      this.model.countDocuments(query).exec(),
    ]);
    return { data: docs.map((doc) => this.toEntity(doc)), total };
  }

  async findById(id: string): Promise<PurchaseOrderEntity | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await this.model.findById(id).populate(POPULATE).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async updateIfStatus(id: string, allowed: PurchaseOrderStatus[], data: Partial<PurchaseOrderEntity>, unset: (keyof PurchaseOrderEntity)[] = []) {
    if (!Types.ObjectId.isValid(id)) return null;
    const $set = this.toDocument(data as PurchaseOrderEntity, true);
    const $unset = Object.fromEntries(unset.map((key) => [key === 'companyId' ? 'company' : key, 1]));
    const doc = await this.model.findOneAndUpdate(
      { _id: id, status: { $in: allowed } },
      { ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) },
      { new: true },
    ).populate(POPULATE).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  /** Entity → document fields. With `partial`, keys that are undefined are left out. */
  private toDocument(order: Partial<PurchaseOrderEntity>, partial = false) {
    const doc: Record<string, any> = {
      branch: objectId(order.branchId),
      series: order.series,
      number: order.number,
      orderNumber: order.orderNumber,
      company: objectId(order.companyId),
      supplierId: objectId(order.supplierId),
      supplier: order.supplier,
      supplierRuc: order.supplierRuc,
      supplierContact: order.supplierContact,
      supplierPhone: order.supplierPhone,
      supplierEmail: order.supplierEmail,
      issueDate: order.issueDate,
      quotationValidUntil: order.quotationValidUntil,
      expectedDeliveryDate: order.expectedDeliveryDate,
      currency: order.currency,
      exchangeRate: order.exchangeRate,
      priceIncludesIgv: order.priceIncludesIgv,
      deliveryPlace: order.deliveryPlace,
      deliveryAddress: order.deliveryAddress,
      transport: order.transport,
      transportRuc: order.transportRuc,
      transportAddress: order.transportAddress,
      paymentForm: order.paymentForm,
      creditDays: order.creditDays,
      requestedBy: order.requestedBy,
      notes: order.notes,
      items: order.items?.map((item) => ({ ...item, product: new Types.ObjectId(item.productId), productId: undefined })),
      subtotal: order.subtotal,
      igv: order.igv,
      total: order.total,
      status: order.status,
      approvedBy: objectId(order.approvedBy),
      approvedAt: order.approvedAt,
      cancelledBy: objectId(order.cancelledBy),
      cancelledAt: order.cancelledAt,
      cancelReason: order.cancelReason,
      convertedPurchaseId: objectId(order.convertedPurchaseId),
      convertedAt: order.convertedAt,
      createdBy: objectId(order.createdBy),
    };
    for (const key of Object.keys(doc)) if (doc[key] === undefined) delete doc[key];
    if (partial) delete doc.branch;
    return doc;
  }

  private toEntity(doc: any): PurchaseOrderEntity {
    const id = (value: any) => value?._id?.toString() || value?.toString() || undefined;
    return {
      id: doc._id.toString(),
      branchId: id(doc.branch),
      series: doc.series,
      number: doc.number,
      orderNumber: doc.orderNumber,
      companyId: id(doc.company),
      supplierId: id(doc.supplierId),
      supplier: doc.supplier,
      supplierRuc: doc.supplierRuc,
      supplierContact: doc.supplierContact,
      supplierPhone: doc.supplierPhone,
      supplierEmail: doc.supplierEmail,
      issueDate: doc.issueDate,
      quotationValidUntil: doc.quotationValidUntil,
      expectedDeliveryDate: doc.expectedDeliveryDate,
      currency: doc.currency || 'PEN',
      exchangeRate: doc.exchangeRate,
      priceIncludesIgv: !!doc.priceIncludesIgv,
      deliveryPlace: doc.deliveryPlace,
      deliveryAddress: doc.deliveryAddress,
      transport: doc.transport,
      transportRuc: doc.transportRuc,
      transportAddress: doc.transportAddress,
      paymentForm: doc.paymentForm || 'CONTADO',
      creditDays: doc.creditDays,
      requestedBy: doc.requestedBy,
      notes: doc.notes,
      items: (doc.items || []).map((item: any) => ({
        productId: id(item.product),
        productName: item.productName,
        unit: item.unit,
        taxType: item.taxType || 'GRAVADO',
        quantity: item.quantity,
        unitPriceSinIgv: item.unitPriceSinIgv,
        unitPriceConIgv: item.unitPriceConIgv,
        subtotal: item.subtotal,
        igv: item.igv,
        total: item.total,
      })),
      subtotal: doc.subtotal,
      igv: doc.igv,
      total: doc.total,
      status: doc.status,
      approvedBy: id(doc.approvedBy),
      approvedByName: doc.approvedBy?.fullName,
      approvedAt: doc.approvedAt,
      cancelledBy: id(doc.cancelledBy),
      cancelledAt: doc.cancelledAt,
      cancelReason: doc.cancelReason,
      convertedPurchaseId: id(doc.convertedPurchaseId),
      convertedAt: doc.convertedAt,
      createdBy: id(doc.createdBy),
      createdByName: doc.createdBy?.fullName,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }
}
