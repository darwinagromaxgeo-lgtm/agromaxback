import { ProductEntity } from '../entities/product.entity';

export interface IProductRepository {
  create(product: ProductEntity): Promise<ProductEntity>;
  createWithEffects(product: ProductEntity, effects: (created: ProductEntity) => Promise<void>): Promise<ProductEntity>;
  completeCatalog(id: string, data: Partial<ProductEntity>, expectedUpdatedAt: Date | null, context: { branchId: string; companyId: string; priceTierId: string; userId: string }): Promise<ProductEntity | null>;
  findAll(filter?: { search?: string; category?: string; activeIngredient?: string; control?: string; isActive?: boolean; billingEnabled?: boolean; sellableOnly?: boolean; supplier?: string; unit?: string; sort?: 'asc' | 'desc' }, page?: number, limit?: number): Promise<{ data: ProductEntity[]; total: number }>;
  findById(id: string): Promise<ProductEntity | null>;
  findByName(name: string): Promise<ProductEntity | null>;
  update(id: string, product: Partial<ProductEntity>): Promise<ProductEntity | null>;
  delete(id: string): Promise<void>;
}

export const PRODUCT_REPOSITORY = 'PRODUCT_REPOSITORY';
