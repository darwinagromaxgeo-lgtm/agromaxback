import { AccountPayableEntity } from '../entities/account-payable.entity';

export interface AccountPayableCurrencySummary { pending: number; overdue: number; count: number; overdueCount: number }
/** totalPending/totalOverdue are soles only; byCurrency keeps each currency separate. */
export interface AccountPayableSummary {
  totalPending: number;
  totalOverdue: number;
  count: number;
  byCurrency: { PEN: AccountPayableCurrencySummary; USD: AccountPayableCurrencySummary };
}

export interface IAccountPayableRepository {
  create(ap: AccountPayableEntity): Promise<AccountPayableEntity>;
  findById(id: string): Promise<AccountPayableEntity | null>;
  findByPurchaseId(purchaseId: string): Promise<AccountPayableEntity | null>;
  findAll(filter?: { supplier?: string; status?: string }, page?: number, limit?: number): Promise<{ data: AccountPayableEntity[]; total: number }>;
  update(id: string, data: Partial<AccountPayableEntity>): Promise<AccountPayableEntity | null>;
  addPayment(id: string, payment: any): Promise<AccountPayableEntity | null>;
  setPaymentVoucher(apId: string, paymentId: string, voucherUrl: string): Promise<void>;
  delete(id: string): Promise<void>;
  findUpcoming(days: number): Promise<AccountPayableEntity[]>;
  findOverdue(): Promise<AccountPayableEntity[]>;
  getSummary(): Promise<AccountPayableSummary>;
}

export const ACCOUNT_PAYABLE_REPOSITORY = 'ACCOUNT_PAYABLE_REPOSITORY';
