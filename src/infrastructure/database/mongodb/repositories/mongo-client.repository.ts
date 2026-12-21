import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ClientUsage, IClientRepository } from '../../../../domain/repositories/client.repository';
import { ClientEntity } from '../../../../domain/entities/client.entity';
import { ClientDocument, ClientDoc } from '../schemas/client.schema';
import { SaleDocument } from '../schemas/sale.schema';
import { QuoteDocument } from '../schemas/quote.schema';
import { CreditAccountDocument } from '../schemas/credit-account.schema';

@Injectable()
export class MongoClientRepository implements IClientRepository {
  constructor(
    @InjectModel(ClientDocument.name) private readonly clientModel: Model<ClientDoc>,
    @InjectModel(SaleDocument.name) private readonly saleModel: Model<SaleDocument>,
    @InjectModel(QuoteDocument.name) private readonly quoteModel: Model<QuoteDocument>,
    @InjectModel(CreditAccountDocument.name) private readonly creditModel: Model<CreditAccountDocument>,
  ) {}

  async create(client: ClientEntity): Promise<ClientEntity> {
    const created = await this.clientModel.create({
      branch: new Types.ObjectId(client.branchId),
      name: client.name.trim(),
      documentNumber: client.documentNumber?.trim() || undefined,
      phone: client.phone,
      email: client.email,
      address: client.address,
      ubigeo: client.ubigeo || undefined,
      hamlet: client.hamlet?.trim() || undefined,
      creditLimit: client.creditLimit || undefined,
      isActive: client.isActive,
    });
    return this.toEntity(created.toObject());
  }

  async findAll(
    filter?: { search?: string; isActive?: boolean },
    page = 1, limit = 20,
  ): Promise<{ data: ClientEntity[]; total: number }> {
    const query: any = {};
    if (filter?.search) {
      query.$or = [
        { name: { $regex: filter.search, $options: 'i' } },
        { documentNumber: { $regex: filter.search, $options: 'i' } },
      ];
    }
    if (filter?.isActive !== undefined) query.isActive = filter.isActive;
    const [data, total] = await Promise.all([
      this.clientModel.find(query).skip((page - 1) * limit).limit(limit).sort({ createdAt: -1 }).lean().exec(),
      this.clientModel.countDocuments(query).exec(),
    ]);
    return { data: data.map((d) => this.toEntity(d)), total };
  }

  async findById(id: string): Promise<ClientEntity | null> {
    const doc = await this.clientModel.findById(id).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async update(id: string, client: Partial<ClientEntity>): Promise<ClientEntity | null> {
    const update: Record<string, any> = { ...client };
    delete update.id;
    delete update.branchId;

    const unset: Record<string, 1> = {};
    if (Object.prototype.hasOwnProperty.call(update, 'documentNumber')) {
      update.documentNumber = update.documentNumber?.trim();
      if (!update.documentNumber) {
        delete update.documentNumber;
        unset.documentNumber = 1;
      }
    }
    if (typeof update.name === 'string') update.name = update.name.trim();
    // Empty location fields and a 0 limit are stored as "not set".
    for (const key of ['ubigeo', 'hamlet'] as const) {
      if (Object.prototype.hasOwnProperty.call(update, key)) {
        update[key] = typeof update[key] === 'string' ? update[key].trim() : update[key];
        if (!update[key]) { delete update[key]; unset[key] = 1; }
      }
    }
    if (Object.prototype.hasOwnProperty.call(update, 'creditLimit') && !update.creditLimit) {
      delete update.creditLimit;
      unset.creditLimit = 1;
    }

    const doc = await this.clientModel
      .findByIdAndUpdate(
        id,
        {
          ...(Object.keys(update).length ? { $set: update } : {}),
          ...(Object.keys(unset).length ? { $unset: unset } : {}),
        },
        { new: true },
      )
      .lean()
      .exec();
    return doc ? this.toEntity(doc) : null;
  }

  async findByDocumentNumber(documentNumber: string): Promise<ClientEntity | null> {
    const doc = await this.clientModel.findOne({ documentNumber }).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async usage(id: string): Promise<ClientUsage> {
    const client = new Types.ObjectId(id);
    const [credits, sales, quotes] = await Promise.all([
      this.creditModel.aggregate<{ credits: number; openCredits: number; pendingDebt: number }>([
        { $match: { client } },
        {
          $group: {
            _id: null,
            credits: { $sum: 1 },
            openCredits: { $sum: { $cond: [{ $and: [{ $in: ['$status', ['PENDING', 'PARTIAL']] }, { $gt: ['$pendingAmount', 0.004] }] }, 1, 0] } },
            pendingDebt: { $sum: { $cond: [{ $in: ['$status', ['PENDING', 'PARTIAL']] }, { $max: ['$pendingAmount', 0] }, 0] } },
          },
        },
      ]).exec(),
      this.saleModel.countDocuments({ client }).exec(),
      this.quoteModel.countDocuments({ client }).exec(),
    ]);
    const summary = credits[0];
    return {
      pendingDebt: Math.round((summary?.pendingDebt ?? 0) * 100) / 100,
      openCredits: summary?.openCredits ?? 0,
      credits: summary?.credits ?? 0,
      sales,
      quotes,
    };
  }

  async delete(id: string): Promise<boolean> {
    // findOneAndDelete goes through the branch scope (a plain deleteOne would not).
    const doc = await this.clientModel.findOneAndDelete({ _id: id }).lean().exec();
    return !!doc;
  }

  private toEntity(doc: any): ClientEntity {
    return {
      id: doc._id.toString(),
      branchId: doc.branch?._id?.toString() || doc.branch?.toString(),
      name: doc.name, documentNumber: doc.documentNumber,
      phone: doc.phone, email: doc.email, address: doc.address,
      ubigeo: doc.ubigeo, hamlet: doc.hamlet, creditLimit: doc.creditLimit,
      isActive: doc.isActive, createdAt: doc.createdAt, updatedAt: doc.updatedAt,
    };
  }
}
