import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { IPurchaseOrderRepository, PURCHASE_ORDER_REPOSITORY } from '../../../domain/repositories/purchase-order.repository';
import { CreatePurchaseDto } from '../../dtos/purchase/create-purchase.dto';
import { RegisterPurchaseUseCase } from '../purchase/register-purchase.use-case';
import { PurchaseOrdersUseCase } from './purchase-orders.use-case';

/**
 * Registers the purchase (supplier invoice) for an approved order. The order is claimed first
 * (APPROVED → CONVERTED) so two people can't convert it twice; if the purchase fails, it goes back
 * to APPROVED. Stock still enters through the purchase's receptions, partial ones included.
 */
@Injectable()
export class ConvertPurchaseOrderUseCase {
  constructor(
    @Inject(PURCHASE_ORDER_REPOSITORY) private readonly orders: IPurchaseOrderRepository,
    private readonly purchaseOrders: PurchaseOrdersUseCase,
    private readonly registerPurchase: RegisterPurchaseUseCase,
  ) {}

  async execute(id: string, dto: CreatePurchaseDto, userId: string, branchId: string) {
    const order = await this.purchaseOrders.get(id);
    this.purchaseOrders.assertStatus(order, ['APPROVED'], 'convertir en compra');
    if (dto.companyId !== order.companyId) throw new BadRequestException('La compra debe ser de la misma empresa que la orden');
    if (!dto.items?.length) throw new BadRequestException('La compra debe tener al menos un producto');

    const claimed = await this.orders.updateIfStatus(id, ['APPROVED'], { status: 'CONVERTED', convertedAt: new Date() });
    if (!claimed) throw new ConflictException(`La orden ${order.orderNumber} ya fue convertida o cambió de estado`);
    try {
      const purchase = await this.registerPurchase.execute(dto, userId, branchId, { purchaseOrderId: id, purchaseOrderNumber: order.orderNumber });
      await this.orders.updateIfStatus(id, ['CONVERTED'], { convertedPurchaseId: purchase.id });
      return purchase;
    } catch (error) {
      await this.orders.updateIfStatus(id, ['CONVERTED'], { status: 'APPROVED' }, ['convertedAt']);
      throw error;
    }
  }
}
