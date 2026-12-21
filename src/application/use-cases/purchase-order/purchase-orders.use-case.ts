import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { IPurchaseOrderRepository, PURCHASE_ORDER_REPOSITORY } from '../../../domain/repositories/purchase-order.repository';
import { IProductRepository, PRODUCT_REPOSITORY } from '../../../domain/repositories/product.repository';
import { COMPANY_REPOSITORY, ICompanyRepository } from '../../../domain/repositories/company.repository';
import { BRANCH_REPOSITORY, IBranchRepository } from '../../../domain/repositories/branch.repository';
import {
  PurchaseOrderEntity, PurchaseOrderItemEntity, PurchaseOrderStatus, PurchaseOrderTaxType,
} from '../../../domain/entities/purchase-order.entity';
import { FilterPurchaseOrderDto, SavePurchaseOrderDto } from '../../dtos/purchase-order/save-purchase-order.dto';

export const IGV_RATE = 0.18;
const SERIES = 'OC';
const EDITABLE: PurchaseOrderStatus[] = ['PENDING', 'APPROVED'];
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const round4 = (value: number) => Math.round((value + Number.EPSILON) * 10000) / 10000;
const text = (value?: string) => value?.trim() || undefined;
const date = (value?: string) => (value ? new Date(value) : undefined);

/** Line amounts. `unitPrice` is with IGV when `includesIgv`, without it otherwise. */
export function purchaseOrderLine(quantity: number, unitPrice: number, taxType: PurchaseOrderTaxType, includesIgv: boolean) {
  const taxed = taxType === 'GRAVADO';
  if (includesIgv) {
    const total = round2(quantity * unitPrice);
    const subtotal = taxed ? round2(total / (1 + IGV_RATE)) : total;
    return { unitPriceConIgv: round4(unitPrice), unitPriceSinIgv: taxed ? round4(unitPrice / (1 + IGV_RATE)) : round4(unitPrice), subtotal, igv: round2(total - subtotal), total };
  }
  const subtotal = round2(quantity * unitPrice);
  const igv = taxed ? round2(subtotal * IGV_RATE) : 0;
  return { unitPriceSinIgv: round4(unitPrice), unitPriceConIgv: taxed ? round4(unitPrice * (1 + IGV_RATE)) : round4(unitPrice), subtotal, igv, total: round2(subtotal + igv) };
}

const STATUS_LABEL: Record<PurchaseOrderStatus, string> = {
  PENDING: 'pendiente', APPROVED: 'aprobada', CANCELLED: 'anulada', CONVERTED: 'convertida en compra',
};

@Injectable()
export class PurchaseOrdersUseCase {
  constructor(
    @Inject(PURCHASE_ORDER_REPOSITORY) private readonly orders: IPurchaseOrderRepository,
    @Inject(PRODUCT_REPOSITORY) private readonly products: IProductRepository,
    @Inject(COMPANY_REPOSITORY) private readonly companies: ICompanyRepository,
    @Inject(BRANCH_REPOSITORY) private readonly branches: IBranchRepository,
  ) {}

  list(filter: FilterPurchaseOrderDto) {
    const endDate = filter.endDate ? new Date(filter.endDate) : undefined;
    if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(filter.endDate!)) endDate.setUTCHours(23, 59, 59, 999);
    return this.orders.findAll(
      { status: filter.status, search: filter.search, startDate: date(filter.startDate), endDate },
      filter.page ?? 1, filter.limit ?? 20,
    );
  }

  async get(id: string) {
    const order = await this.orders.findById(id);
    if (!order) throw new NotFoundException('Orden de compra no encontrada en la sucursal activa');
    return order;
  }

  async create(dto: SavePurchaseOrderDto, userId: string, branchId: string) {
    const fields = await this.prepare(dto, branchId);
    const number = await this.orders.nextNumber(SERIES, branchId);
    return this.orders.create({
      ...fields, branchId, series: SERIES, number, orderNumber: `${SERIES}-${String(number).padStart(6, '0')}`,
      status: 'PENDING', createdBy: userId,
    });
  }

  /** Editing an approved order sends it back to PENDING: the change needs a new approval. */
  async update(id: string, dto: SavePurchaseOrderDto, branchId: string) {
    const current = await this.get(id);
    this.assertStatus(current, EDITABLE, 'editar');
    const fields = await this.prepare(dto, branchId);
    const empty = (Object.keys(fields) as (keyof typeof fields)[]).filter((key) => fields[key] === undefined);
    const updated = await this.orders.updateIfStatus(id, EDITABLE, { ...fields, status: 'PENDING' }, [...empty, 'approvedBy', 'approvedAt']);
    if (!updated) throw new ConflictException('La orden cambió mientras la editabas. Vuelve a abrirla');
    return updated;
  }

  async approve(id: string, userId: string) {
    const current = await this.get(id);
    this.assertStatus(current, ['PENDING'], 'aprobar');
    const updated = await this.orders.updateIfStatus(id, ['PENDING'], { status: 'APPROVED', approvedBy: userId, approvedAt: new Date() });
    if (!updated) throw new ConflictException('La orden cambió mientras la aprobabas. Vuelve a abrirla');
    return updated;
  }

  async cancel(id: string, reason: string, userId: string) {
    if (!reason?.trim()) throw new BadRequestException('Indica el motivo de la anulación');
    const current = await this.get(id);
    this.assertStatus(current, EDITABLE, 'anular');
    const updated = await this.orders.updateIfStatus(id, EDITABLE, { status: 'CANCELLED', cancelledBy: userId, cancelledAt: new Date(), cancelReason: reason.trim() });
    if (!updated) throw new ConflictException('La orden cambió mientras la anulabas. Vuelve a abrirla');
    return updated;
  }

  assertStatus(order: PurchaseOrderEntity, allowed: PurchaseOrderStatus[], action: string) {
    if (!allowed.includes(order.status)) {
      throw new ConflictException(`No se puede ${action} la orden ${order.orderNumber}: está ${STATUS_LABEL[order.status]}`);
    }
  }

  private async prepare(dto: SavePurchaseOrderDto, branchId: string) {
    const company = await this.companies.findById(dto.companyId);
    if (!company || company.isActive === false) throw new BadRequestException('Empresa no encontrada o inactiva');
    const branch = await this.branches.findById(branchId);
    if (branch && branch.companyIds.length > 0 && !branch.companyIds.includes(dto.companyId)) {
      throw new BadRequestException(`La empresa no está habilitada en ${branch.name}`);
    }
    const currency = dto.currency ?? 'PEN';
    if (currency === 'USD' && !dto.exchangeRate) throw new BadRequestException('Indica el tipo de cambio para una orden en dólares');
    const paymentForm = dto.paymentForm ?? 'CONTADO';
    if (paymentForm !== 'CONTADO' && !dto.creditDays) throw new BadRequestException('Indica los días de crédito');
    if (!dto.supplier?.trim()) throw new BadRequestException('Indica el proveedor');

    const includesIgv = !!dto.priceIncludesIgv;
    const seen = new Set<string>();
    const items: PurchaseOrderItemEntity[] = [];
    for (const item of dto.items) {
      if (seen.has(item.productId)) throw new BadRequestException('Un producto aparece dos veces: suma las cantidades en una sola línea');
      seen.add(item.productId);
      const product = await this.products.findById(item.productId);
      if (!product || product.isActive === false) throw new BadRequestException('Uno de los productos no existe o está inactivo');
      const taxType = (item.taxType || product.taxType || 'GRAVADO') as PurchaseOrderTaxType;
      items.push({
        productId: item.productId, productName: product.name, unit: product.unit, taxType, quantity: item.quantity,
        ...purchaseOrderLine(item.quantity, item.unitPrice, taxType, includesIgv),
      });
    }
    const sum = (key: 'subtotal' | 'igv' | 'total') => round2(items.reduce((total, item) => total + item[key], 0));

    return {
      companyId: dto.companyId,
      supplierId: dto.supplierId || undefined,
      supplier: dto.supplier.trim(),
      supplierRuc: text(dto.supplierRuc),
      supplierContact: text(dto.supplierContact),
      supplierPhone: text(dto.supplierPhone),
      supplierEmail: text(dto.supplierEmail),
      issueDate: new Date(dto.issueDate),
      quotationValidUntil: date(dto.quotationValidUntil || undefined),
      expectedDeliveryDate: date(dto.expectedDeliveryDate || undefined),
      currency,
      exchangeRate: currency === 'USD' ? dto.exchangeRate : undefined,
      priceIncludesIgv: includesIgv,
      deliveryPlace: text(dto.deliveryPlace),
      deliveryAddress: text(dto.deliveryAddress),
      transport: text(dto.transport),
      transportRuc: text(dto.transportRuc),
      transportAddress: text(dto.transportAddress),
      paymentForm,
      creditDays: paymentForm === 'CONTADO' ? undefined : dto.creditDays,
      requestedBy: text(dto.requestedBy),
      notes: text(dto.notes),
      items,
      subtotal: sum('subtotal'),
      igv: sum('igv'),
      total: sum('total'),
    };
  }
}
