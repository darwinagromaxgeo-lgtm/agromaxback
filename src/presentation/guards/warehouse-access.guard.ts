import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { WAREHOUSE_DENIED_KEY } from '../../common/decorators/warehouse-access.decorator';

@Injectable()
export class WarehouseAccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>('isPublic', targets)) return true;
    const request = context.switchToHttp().getRequest();
    // SellerAccessGuard refreshes the account role, BranchAccessGuard resolves its branch role.
    const role = request.user?.effectiveRole || request.user?.role;
    if (role !== 'ALMACENERO') return true;
    if (!this.reflector.getAllAndOverride<boolean>(WAREHOUSE_DENIED_KEY, targets)) return true;
    throw new ForbiddenException('El perfil Almacenero solo gestiona inventario, sin acceso a ventas, caja, compras ni finanzas');
  }
}
