import { ProductEntity } from '../../domain/entities/product.entity';
import { CategoryEntity } from '../../domain/entities/category.entity';
import { sunatUnit } from './billing-calculation';

export interface CatalogPriceContext { branchId?: string; companyId?: string; priceTierId?: string; global?: boolean; }

export function resolveCatalogPrice(product: ProductEntity, context: CatalogPriceContext) {
  const prices = product.prices || [];
  const tier = (price: ProductEntity['prices'][number]) => !context.priceTierId || price.priceTierId === context.priceTierId;
  return prices.find(price => tier(price) && price.branchId === context.branchId && price.companyId === context.companyId)
    || prices.find(price => tier(price) && price.branchId === context.branchId && !price.companyId)
    || prices.find(price => tier(price) && !price.branchId && price.companyId === context.companyId)
    || prices.find(price => tier(price) && !price.branchId && !price.companyId);
}

export function productCatalogPendingFields(product: ProductEntity, context?: CatalogPriceContext): string[] {
  const pending: string[] = [];
  if (!['GRAVADO', 'EXONERADO', 'INAFECTO'].includes(product.taxType || '')) pending.push('afectación de IGV');
  try { sunatUnit(product.unit || ''); } catch { pending.push('unidad de venta'); }
  const branchId = context?.global ? undefined : context?.branchId || product.catalogImport?.branchId;
  const price = context?.companyId ? resolveCatalogPrice(product, context)?.price : undefined;
  const hasPrice = context?.companyId ? Number.isFinite(price) && price! > 0
    : product.prices?.some(price => Number.isFinite(price.price) && price.price > 0 && (!price.branchId || !branchId || price.branchId === branchId));
  if (!hasPrice) pending.push('precio de venta');
  if (!product.categoryId || product.categoryId === product.catalogImport?.pendingCategoryId) pending.push('categoría');
  return pending;
}

export function productCategoryReady(product: ProductEntity, category: CategoryEntity | null | undefined): boolean {
  return !!category?.isActive && category.name.trim().toLocaleLowerCase() !== 'por clasificar' && category.id !== product.catalogImport?.pendingCategoryId;
}

export function globalProductCatalogStatus(product: ProductEntity, category?: CategoryEntity | null): 'PENDING_REVIEW' | 'READY' {
  return productCatalogPendingFields(product, { global: true }).length || (category !== undefined && !productCategoryReady(product, category)) ? 'PENDING_REVIEW' : 'READY';
}
