import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ICompanyRepository } from '../../../../domain/repositories/company.repository';
import { CompanyBankAccount, CompanyEntity } from '../../../../domain/entities/company.entity';
import { CompanyDocument, CompanyDoc } from '../schemas/company.schema';

@Injectable()
export class MongoCompanyRepository implements ICompanyRepository {
  constructor(
    @InjectModel(CompanyDocument.name) private readonly companyModel: Model<CompanyDoc>,
  ) {}

  async create(company: CompanyEntity): Promise<CompanyEntity> {
    const created = await this.companyModel.create(company);
    return this.toEntity(created.toObject());
  }

  async findAll(): Promise<CompanyEntity[]> {
    const docs = await this.companyModel.find().lean().exec();
    return docs.map((d) => this.toEntity(d));
  }

  async findById(id: string): Promise<CompanyEntity | null> {
    const doc = await this.companyModel.findById(id).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async update(id: string, company: Partial<CompanyEntity>): Promise<CompanyEntity | null> {
    const doc = await this.companyModel.findByIdAndUpdate(id, company, { new: true }).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async delete(id: string): Promise<void> {
    await this.companyModel.findByIdAndUpdate(id, { isActive: false }).exec();
  }

  async updateBankAccounts(id: string, accounts: CompanyBankAccount[], expectedRevision: number): Promise<CompanyEntity | null> {
    const revision = expectedRevision === 0
      ? { $or: [{ bankAccountsRevision: 0 }, { bankAccountsRevision: { $exists: false } }] }
      : { bankAccountsRevision: expectedRevision };
    const doc = await this.companyModel.findOneAndUpdate({ _id: id, ...revision },
      { $set: { bankAccounts: accounts }, $inc: { bankAccountsRevision: 1 } },
      { new: true, runValidators: true }).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async findByRuc(ruc: string): Promise<CompanyEntity | null> {
    const doc = await this.companyModel.findOne({ ruc }).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async findLogo(filter: { id?: string; ruc?: string }): Promise<string | null> {
    const query = filter.id ? { _id: filter.id } : filter.ruc ? { ruc: filter.ruc } : null;
    if (!query) return null;
    const doc: any = await this.companyModel.findOne(query).select('+logo').lean().exec();
    return doc?.logo || null;
  }

  async setLogo(id: string, logo: string | null): Promise<CompanyEntity | null> {
    const update = logo ? { $set: { logo, logoUpdatedAt: new Date() } } : { $unset: { logo: 1, logoUpdatedAt: 1 } };
    const doc = await this.companyModel.findByIdAndUpdate(id, update, { new: true }).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  private toEntity(doc: any): CompanyEntity {
    return {
      id: doc._id.toString(), name: doc.name, ruc: doc.ruc,
      address: doc.address, phone: doc.phone, isActive: doc.isActive,
      bankAccounts: (doc.bankAccounts || []).map((account: CompanyBankAccount) => ({ ...(account.type && { type: account.type }), bank: account.bank, currency: account.currency, accountNumber: account.accountNumber, cci: account.cci, holder: account.holder, isActive: account.isActive })),
      bankAccountsRevision: doc.bankAccountsRevision ?? 0,
      ...(doc.logoUpdatedAt ? { logoUpdatedAt: doc.logoUpdatedAt } : {}),
      createdAt: doc.createdAt, updatedAt: doc.updatedAt,
    };
  }
}
