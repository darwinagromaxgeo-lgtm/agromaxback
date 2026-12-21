import { ForbiddenException } from '@nestjs/common';
import { ProductEntity } from '../../domain/entities/product.entity';

export function configuredSalePrice(product: ProductEntity, tierId: string, companyId: string, branchId: string): number | undefined {
  const prices = product.prices || [];
  return (
    prices.find(p => p.priceTierId === tierId && p.branchId === branchId && p.companyId === companyId)
    || prices.find(p => p.priceTierId === tierId && p.branchId === branchId && !p.companyId)
    || prices.find(p => p.priceTierId === tierId && !p.branchId && p.companyId === companyId)
    || prices.find(p => p.priceTierId === tierId && !p.branchId && !p.companyId)
  )?.price;
}

export function assertConfiguredSalePrice(product: ProductEntity, item: { priceTier: string; companyId: string; unitPrice: number }, branchId: string): void {
  const configured = configuredSalePrice(product, item.priceTier, item.companyId, branchId);
  if (configured === undefined || !Number.isFinite(configured) || item.unitPrice !== configured) {
    throw new ForbiddenException(`Solo un administrador puede cambiar el precio de "${product.name}". Usa el precio configurado para la sucursal, empresa y rango seleccionados`);
  }
}

/** Sellers allowed to change prices still can't go below the minimum price derived from the purchase cost. */
export function assertNotBelowMinimumPrice(product: ProductEntity, item: { unitPrice: number }): void {
  const minimum = Number(product.minSalePrice);
  if (Number.isFinite(minimum) && minimum > 0 && item.unitPrice + 1e-9 < minimum) {
    throw new ForbiddenException(`El precio de "${product.name}" no puede ser menor al precio mínimo permitido. Pide a un administrador que lo autorice`);
  }
}
