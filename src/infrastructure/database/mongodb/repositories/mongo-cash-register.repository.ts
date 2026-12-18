import { Injectable, BadRequestException, ConflictException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { ICashRegisterRepository } from '../../../../domain/repositories/cash-register.repository';
import { CashRegisterEntity, CashRegisterEditHistory } from '../../../../domain/entities/cash-register.entity';
import { cashMethodKey, entryPaymentMethod } from '../../../../shared/utils/cash-summary';
import { CashRegisterDocument, CashRegisterDoc } from '../schemas/cash-register.schema';

function revisionFilter(revision?: number) {
  if (revision === undefined) return {};
  return revision === 0 ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] } : { __v: revision };
}

@Injectable()
export class MongoCashRegisterRepository implements ICashRegisterRepository {
  constructor(
    @InjectModel(CashRegisterDocument.name) private readonly model: Model<CashRegisterDoc>,
  ) {}

  async create(register: CashRegisterEntity): Promise<CashRegisterEntity> {
    const created = await this.model.create({
      date: register.date,
      openingBalance: register.openingBalance,
      status: register.status,
      entries: [],
      createdBy: register.createdBy || undefined,
    });
    return this.toEntity(created.toObject());
  }

  async findByDate(date: string): Promise<CashRegisterEntity | null> {
    const doc = await this.model.findOne({ date }).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async findById(id: string): Promise<CashRegisterEntity | null> {
    const doc = await this.model.findById(id).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async findAll(
    filter?: { startDate?: string; endDate?: string; status?: string },
    page = 1, limit = 20,
  ): Promise<{ data: CashRegisterEntity[]; total: number }> {
    const query: any = {};
    if (filter?.status) query.status = filter.status;
    if (filter?.startDate || filter?.endDate) {
      query.date = {};
      if (filter.startDate) query.date.$gte = filter.startDate;
      if (filter.endDate) query.date.$lte = filter.endDate;
    }
    const [data, total] = await Promise.all([
      this.model.find(query).skip((page - 1) * limit).limit(limit).sort({ date: -1 }).lean().exec(),
      this.model.countDocuments(query).exec(),
    ]);
    return { data: data.map((d) => this.toEntity(d)), total };
  }

  async update(id: string, data: Partial<CashRegisterEntity>): Promise<CashRegisterEntity | null> {
    const doc = await this.model.findByIdAndUpdate(id, { $set: data, $inc: { __v: 1 } }, { new: true }).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async closeIfUnchanged(id: string, revision: number, data: Partial<CashRegisterEntity>): Promise<CashRegisterEntity | null> {
    const doc = await this.model.findOneAndUpdate({ _id: id, status: 'OPEN', ...revisionFilter(revision) }, { $set: data, $inc: { __v: 1 } }, { new: true }).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  async adjustOpeningBalance(
    id: string,
    newBalance: number,
    historyEntry: { previousAmount: number; newAmount: number; reason: string; adjustedBy?: string; adjustedAt: Date },
  ): Promise<CashRegisterEntity | null> {
    const doc = await this.model.findOneAndUpdate(
      { _id: id, status: 'OPEN' },
      {
        $set: { openingBalance: newBalance },
        $push: { openingBalanceHistory: historyEntry },
        $inc: { __v: 1 },
      },
      { new: true },
    ).lean().exec();
    if (!doc) throw new ConflictException('La caja cambió o fue cerrada. Actualiza la pantalla');
    return this.toEntity(doc);
  }

  async addEntry(id: string, entry: any, expectedRevision?: number): Promise<CashRegisterEntity | null> {
    const doc = await this.model.findOneAndUpdate({ _id: id, status: 'OPEN', ...revisionFilter(expectedRevision) }, { $push: { entries: entry }, $inc: { __v: 1 } }, { new: true }).lean().exec();
    if (!doc) throw new ConflictException('La caja cambió o fue cerrada. Actualiza la pantalla');
    return this.toEntity(doc);
  }

  async updateEntry(registerId: string, entryId: string, data: any): Promise<CashRegisterEntity | null> {
    return this.writeEntry(registerId, entryId, data, false);
  }

  async updateOpenEntry(registerId: string, entryId: string, data: any, expectedRevision?: number): Promise<CashRegisterEntity | null> {
    const result = await this.writeEntry(registerId, entryId, data, true, undefined, expectedRevision);
    if (!result) throw new ConflictException('La caja cambió o fue cerrada. Actualiza la pantalla');
    return result;
  }

  async correctLinkedPaymentMethod(registerId: string, entryId: string, method: { id: string; name: string }, history: CashRegisterEditHistory): Promise<CashRegisterEntity | null> {
    const changed = new ConflictException('La caja cambió o fue cerrada. Actualiza la pantalla');
    const cents = (value: number) => Math.round(value * 100);
    const methodId = new Types.ObjectId(method.id), now = new Date();
    const db = this.model.db.db!;
    const session = await this.model.db.startSession();
    try {
      let result: any;
      await session.withTransaction(async () => {
        const register: any = await this.model.findOne({ _id: registerId, status: 'OPEN' }).session(session).lean().exec();
        const entry = register?.entries.find((e: any) => String(e._id) === entryId && !e.isDeleted);
        if (!entry) throw changed;
        const branch = register.branch;
        const previousName = entryPaymentMethod(entry), previousKey = cashMethodKey(previousName);
        const sameMethod = (payment: any) => (!!entry.paymentMethodId && String(payment.paymentMethod) === String(entry.paymentMethodId)) || cashMethodKey(payment.paymentMethodName || '') === previousKey;
        const correctSale = async (saleId: any, required: boolean) => {
          const sale = await db.collection<any>('sales').findOne({ _id: new Types.ObjectId(String(saleId)), branch }, { session });
          if (!sale) { if (required) throw new ConflictException('No se encontró la venta original de este movimiento'); return; }
          if (sale.isCancelled) { if (required) throw new BadRequestException('La venta de este movimiento está anulada'); return; }
          const payments = sale.payments || [];
          if (!payments.length) return;
          const index = payments.findIndex((p: any) => sameMethod(p) && cents(p.amount) === cents(entry.amount));
          if (index < 0) { if (required) throw new ConflictException('El pago registrado en la venta no coincide con este movimiento. Revisa la venta'); return; }
          const write = await db.collection('sales').updateOne(
            { _id: sale._id, branch, isCancelled: { $ne: true }, [`payments.${index}.paymentMethodName`]: payments[index].paymentMethodName, [`payments.${index}.amount`]: payments[index].amount },
            { $set: { [`payments.${index}.paymentMethod`]: methodId, [`payments.${index}.paymentMethodName`]: method.name, updatedAt: now }, $inc: { __v: 1 } }, { session });
          if (write.modifiedCount !== 1) throw new ConflictException('La venta cambió durante la corrección. Actualiza la pantalla');
        };
        // The fiscal document already issued keeps its own data: only the sale, the credit payment and cash change.
        if (entry.referenceId && entry.referenceType === 'Sale') await correctSale(entry.referenceId, true);
        if (entry.referenceId && entry.referenceType === 'CreditAccount') {
          const credits = db.collection<any>('credit_accounts');
          const credit = await credits.findOne({ _id: entry.referenceId, branch, 'payments.cashRegisterEntryId': entry._id }, { session });
          if (!credit) throw new ConflictException('No se encontró el abono original de este movimiento');
          const payment = credit.payments.find((p: any) => String(p.cashRegisterEntryId) === String(entry._id));
          await credits.updateOne({ _id: credit._id, branch, 'payments.cashRegisterEntryId': entry._id }, { $set: { 'payments.$.paymentMethod': methodId, 'payments.$.paymentMethodName': method.name, updatedAt: now }, $inc: { __v: 1 } }, { session });
          const initialSale = String(payment?.notes || '').match(/^Abono inicial de venta ([a-f0-9]{24})$/i)?.[1];
          if (initialSale) await correctSale(initialSale, false);
        }
        const description = /\s+\[[^\]]+\]\s*$/.test(entry.description) ? entry.description.replace(/\s+\[[^\]]+\]\s*$/, ` [${method.name}]`) : entry.description;
        result = await this.writeEntry(registerId, entryId, { paymentMethodId: method.id, paymentMethodName: method.name, description, $push: { editHistory: history } }, true, session);
        if (!result) throw changed;
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  private async writeEntry(registerId: string, entryId: string, data: any, onlyOpen: boolean, session?: ClientSession, expectedRevision?: number): Promise<CashRegisterEntity | null> {
    const setFields: any = {};
    const pushFields: any = {};
    for (const [key, value] of Object.entries(data)) {
      if (key === '$push') {
        for (const [pushKey, pushValue] of Object.entries(value as any)) {
          pushFields[`entries.$.${pushKey}`] = pushValue;
        }
      } else {
        setFields[`entries.$.${key}`] = value;
      }
    }
    const update: any = { $inc: { __v: 1 } };
    if (Object.keys(setFields).length > 0) update.$set = setFields;
    if (Object.keys(pushFields).length > 0) update.$push = pushFields;

    const doc = await this.model.findOneAndUpdate(
      { _id: registerId, ...revisionFilter(expectedRevision), ...(onlyOpen ? { status: 'OPEN', entries: { $elemMatch: { _id: entryId, isDeleted: { $ne: true } } } } : { 'entries._id': entryId }) },
      update,
      { new: true, session },
    ).lean().exec();
    return doc ? this.toEntity(doc) : null;
  }

  private toEntity(doc: any): CashRegisterEntity {
    return {
      id: doc._id.toString(),
      branchId: doc.branch?.toString(),
      revision: doc.__v || 0,
      date: doc.date,
      openingBalance: doc.openingBalance,
      openingBalanceHistory: (doc.openingBalanceHistory || []).map((h: any) => ({
        previousAmount: h.previousAmount,
        newAmount: h.newAmount,
        reason: h.reason,
        adjustedBy: h.adjustedBy?.toString(),
        adjustedAt: h.adjustedAt,
      })),
      status: doc.status,
      entries: (doc.entries || []).map((e: any) => ({
        id: e._id?.toString(),
        type: e.type,
        category: e.category,
        description: e.description,
        amount: e.amount,
        amountFromRegister: e.amountFromRegister,
        fundingNote: e.fundingNote || undefined,
        paymentMethodId: e.paymentMethodId?.toString(),
        paymentMethodName: e.paymentMethodName,
        paymentGroupId: e.paymentGroupId,
        paymentGroupTotal: e.paymentGroupTotal,
        referenceId: e.referenceId?.toString(),
        referenceType: e.referenceType,
        voucherType: e.voucherType || (e.hasBoleta ? 'BOLETA' : 'NONE'),
        voucherSeries: e.voucherSeries,
        voucherNumber: e.voucherNumber,
        clientName: e.clientName || undefined,
        isDeleted: e.isDeleted || false,
        deletedBy: e.deletedBy?.toString(),
        deletedAt: e.deletedAt,
        deleteReason: e.deleteReason,
        editHistory: (e.editHistory || []).map((h: any) => ({
          previousAmount: h.previousAmount,
          newAmount: h.newAmount,
          reason: h.reason,
          editedBy: h.editedBy?.toString(),
          editedAt: h.editedAt,
          previousPaymentMethodName: h.previousPaymentMethodName,
          newPaymentMethodName: h.newPaymentMethodName,
          previousAmountFromRegister: h.previousAmountFromRegister,
          newAmountFromRegister: h.newAmountFromRegister,
          previousFundingNote: h.previousFundingNote,
          newFundingNote: h.newFundingNote,
        })),
        createdBy: e.createdBy?.toString(),
        createdAt: e.createdAt,
        remisionGuia: e.remisionGuia,
      })),
      closingBalance: doc.closingBalance,
      cashCount: doc.cashCount,
      closedBy: doc.closedBy?.toString(),
      closedAt: doc.closedAt,
      notes: doc.notes,
      createdBy: doc.createdBy?.toString(),
      createdAt: doc.createdAt,
    };
  }
}
