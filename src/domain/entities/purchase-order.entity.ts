export type PurchaseOrderStatus = 'PENDING' | 'APPROVED' | 'CANCELLED' | 'CONVERTED';
export type PurchaseOrderPaymentForm = 'CONTADO' | 'CREDITO' | 'LETRA';
export type PurchaseOrderTaxType = 'GRAVADO' | 'EXONERADO' | 'INAFECTO';

export interface PurchaseOrderItemEntity {
  productId: string;
  productName: string;
  unit?: string;
  taxType: PurchaseOrderTaxType;
  quantity: number;
  /** Unit price without IGV. */
  unitPriceSinIgv: number;
  /** Unit price with IGV (equal to the above when not GRAVADO). */
  unitPriceConIgv: number;
  /** Line base (without IGV), IGV and total, rounded to cents. */
  subtotal: number;
  igv: number;
  total: number;
}

export interface PurchaseOrderEntity {
  id?: string;
  branchId: string;
  series: string;
  number: number;
  /** e.g. OC-000012 — per branch. */
  orderNumber: string;
  /** The company (RUC) that buys and receives. */
  companyId: string;
  supplierId?: string;
  supplier: string;
  supplierRuc?: string;
  supplierContact?: string;
  supplierPhone?: string;
  supplierEmail?: string;
  issueDate: Date;
  quotationValidUntil?: Date;
  expectedDeliveryDate?: Date;
  currency: 'PEN' | 'USD';
  exchangeRate?: number;
  priceIncludesIgv: boolean;
  deliveryPlace?: string;
  deliveryAddress?: string;
  transport?: string;
  transportRuc?: string;
  transportAddress?: string;
  paymentForm: PurchaseOrderPaymentForm;
  creditDays?: number;
  requestedBy?: string;
  notes?: string;
  items: PurchaseOrderItemEntity[];
  subtotal: number;
  igv: number;
  total: number;
  status: PurchaseOrderStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: Date;
  cancelledBy?: string;
  cancelledAt?: Date;
  cancelReason?: string;
  convertedPurchaseId?: string;
  convertedAt?: Date;
  createdBy?: string;
  createdByName?: string;
  createdAt?: Date;
  updatedAt?: Date;
}
