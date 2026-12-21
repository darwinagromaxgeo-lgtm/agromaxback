import { PurchaseOrderEntity, PurchaseOrderStatus } from '../entities/purchase-order.entity';

export interface PurchaseOrderFilter {
  status?: PurchaseOrderStatus;
  /** Matches order number, supplier name or RUC. */
  search?: string;
  startDate?: Date;
  endDate?: Date;
}

export interface IPurchaseOrderRepository {
  nextNumber(series: string, branchId: string): Promise<number>;
  create(order: PurchaseOrderEntity): Promise<PurchaseOrderEntity>;
  findAll(filter: PurchaseOrderFilter, page?: number, limit?: number): Promise<{ data: PurchaseOrderEntity[]; total: number }>;
  findById(id: string): Promise<PurchaseOrderEntity | null>;
  /** Updates only while the order is in one of `allowed` statuses; null when it isn't (or doesn't exist). */
  updateIfStatus(id: string, allowed: PurchaseOrderStatus[], data: Partial<PurchaseOrderEntity>, unset?: (keyof PurchaseOrderEntity)[]): Promise<PurchaseOrderEntity | null>;
}

export const PURCHASE_ORDER_REPOSITORY = 'PURCHASE_ORDER_REPOSITORY';
