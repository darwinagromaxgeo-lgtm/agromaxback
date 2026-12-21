import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PurchaseOrderCounterDocument, PurchaseOrderCounterSchema, PurchaseOrderDocument, PurchaseOrderSchema,
} from '../infrastructure/database/mongodb/schemas/purchase-order.schema';
import { MongoPurchaseOrderRepository } from '../infrastructure/database/mongodb/repositories/mongo-purchase-order.repository';
import { PURCHASE_ORDER_REPOSITORY } from '../domain/repositories/purchase-order.repository';
import { PurchaseOrdersUseCase } from '../application/use-cases/purchase-order/purchase-orders.use-case';
import { ConvertPurchaseOrderUseCase } from '../application/use-cases/purchase-order/convert-purchase-order.use-case';
import { PurchaseOrderController } from '../presentation/controllers/purchase-order.controller';
import { PurchaseModule } from './purchase.module';
import { ProductModule } from './product.module';
import { CompanyModule } from './company.module';
import { BranchModule } from './branch.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PurchaseOrderDocument.name, schema: PurchaseOrderSchema },
      { name: PurchaseOrderCounterDocument.name, schema: PurchaseOrderCounterSchema },
    ]),
    PurchaseModule, ProductModule, CompanyModule, BranchModule,
  ],
  controllers: [PurchaseOrderController],
  providers: [
    { provide: PURCHASE_ORDER_REPOSITORY, useClass: MongoPurchaseOrderRepository },
    PurchaseOrdersUseCase,
    ConvertPurchaseOrderUseCase,
  ],
})
export class PurchaseOrderModule {}
