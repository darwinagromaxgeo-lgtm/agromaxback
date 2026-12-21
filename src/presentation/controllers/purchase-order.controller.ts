import { Body, Controller, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { AccountingRead } from '../../common/decorators/accounting-access.decorator';
import { WarehouseDenied } from '../../common/decorators/warehouse-access.decorator';
import { BranchScoped } from '../../common/decorators/branch-scoped.decorator';
import { CurrentBranch } from '../../common/decorators/current-branch.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CancelPurchaseOrderDto, FilterPurchaseOrderDto, SavePurchaseOrderDto } from '../../application/dtos/purchase-order/save-purchase-order.dto';
import { CreatePurchaseDto } from '../../application/dtos/purchase/create-purchase.dto';
import { PurchaseOrdersUseCase } from '../../application/use-cases/purchase-order/purchase-orders.use-case';
import { ConvertPurchaseOrderUseCase } from '../../application/use-cases/purchase-order/convert-purchase-order.use-case';

@ApiTags('Purchase Orders')
@ApiBearerAuth('JWT')
@AccountingRead()
@WarehouseDenied()
@Controller('purchase-orders')
@BranchScoped()
export class PurchaseOrderController {
  constructor(
    private readonly orders: PurchaseOrdersUseCase,
    private readonly convertOrder: ConvertPurchaseOrderUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Listar órdenes de compra', description: 'Filtros: estado, búsqueda (número, proveedor o RUC) y rango de fechas de emisión' })
  list(@Query() filter: FilterPurchaseOrderDto) { return this.orders.list(filter); }

  @Get(':id')
  @ApiParam({ name: 'id', description: 'ID de la orden' })
  @ApiOperation({ summary: 'Obtener orden de compra' })
  get(@Param('id') id: string) { return this.orders.get(id); }

  @Post()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Crear orden de compra', description: 'Queda pendiente de aprobación. El número es correlativo por sucursal (OC-000001)' })
  create(@Body() dto: SavePurchaseOrderDto, @CurrentUser('id') userId: string, @CurrentBranch('id') branchId: string) {
    return this.orders.create(dto, userId, branchId);
  }

  @Put(':id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Editar orden de compra', description: 'Solo pendiente o aprobada; una orden aprobada vuelve a pendiente' })
  update(@Param('id') id: string, @Body() dto: SavePurchaseOrderDto, @CurrentBranch('id') branchId: string) {
    return this.orders.update(id, dto, branchId);
  }

  @Patch(':id/approve')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Aprobar orden de compra' })
  approve(@Param('id') id: string, @CurrentUser('id') userId: string) { return this.orders.approve(id, userId); }

  @Patch(':id/cancel')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Anular orden de compra', description: 'Solo pendiente o aprobada' })
  cancel(@Param('id') id: string, @Body() dto: CancelPurchaseOrderDto, @CurrentUser('id') userId: string) {
    return this.orders.cancel(id, dto.reason, userId);
  }

  @Post(':id/convert')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Convertir en compra', description: 'Registra la compra (factura del proveedor) de una orden aprobada. El stock entra al recepcionar la compra' })
  convert(@Param('id') id: string, @Body() dto: CreatePurchaseDto, @CurrentUser('id') userId: string, @CurrentBranch('id') branchId: string) {
    return this.convertOrder.execute(id, dto, userId, branchId);
  }
}
