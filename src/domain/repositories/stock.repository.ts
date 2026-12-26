import { StockEntity } from '../entities/stock.entity';
import { StockValuationRow } from '../entities/stock-valuation.entity';

export interface IStockRepository {
  findByProductAndCompany(productId: string, companyId: string, branchId?: string): Promise<StockEntity | null>;
  findByCompany(companyId: string, page?: number, limit?: number, branchId?: string): Promise<{ data: StockEntity[]; total: number }>;
  findByProduct(productId: string, branchId?: string): Promise<StockEntity[]>;
  findAcrossBranches(productId: string, companyId: string): Promise<StockEntity[]>;
  findAll(branchId?: string): Promise<StockEntity[]>;
  findValuation(companyId: string, branchId: string): Promise<StockValuationRow[]>;
  upsert(productId: string, companyId: string, quantityChange: number, branchId?: string): Promise<StockEntity>;
  decrementIfAvailable(productId: string, companyId: string, quantity: number, branchId: string): Promise<StockEntity | null>;
  decrementToZero(productId: string, companyId: string, quantity: number, branchId?: string): Promise<StockEntity | null>;
  getLowStock(companyId: string, threshold: number, branchId?: string): Promise<StockEntity[]>;
}

export const STOCK_REPOSITORY = 'STOCK_REPOSITORY';
