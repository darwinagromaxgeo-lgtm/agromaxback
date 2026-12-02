import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PRODUCT_REPOSITORY, IProductRepository } from '../../../domain/repositories/product.repository';
import { STOCK_REPOSITORY, IStockRepository } from '../../../domain/repositories/stock.repository';
import { PRODUCT_LOT_REPOSITORY, IProductLotRepository } from '../../../domain/repositories/product-lot.repository';
import { COMPANY_REPOSITORY, ICompanyRepository } from '../../../domain/repositories/company.repository';
import { CATEGORY_REPOSITORY, ICategoryRepository } from '../../../domain/repositories/category.repository';
import { PRICE_TIER_REPOSITORY, IPriceTierRepository } from '../../../domain/repositories/price-tier.repository';
import { BranchEntity } from '../../../domain/entities/branch.entity';
import { ProductEntity } from '../../../domain/entities/product.entity';
import { CategoryEntity } from '../../../domain/entities/category.entity';
import { CatalogReason, CompleteProductCatalogDto, ReviewProductCatalogDto } from '../../dtos/product/review-product-catalog.dto';
import { globalProductCatalogStatus, productCatalogPendingFields, productCategoryReady, resolveCatalogPrice } from '../../services/product-catalog-readiness';
import { sunatUnit } from '../../services/billing-calculation';

const reasonCodes: Record<string, CatalogReason> = { 'precio de venta': 'PRICE', 'afectación de IGV': 'TAX', 'unidad de venta': 'UNIT', 'categoría': 'CATEGORY' };
const labels: Record<CatalogReason, string> = { PRICE: 'Falta precio', TAX: 'IGV por confirmar', UNIT: 'Unidad por confirmar', CATEGORY: 'Categoría por completar', REVIEW: 'Revisión pendiente' };
const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();

@Injectable()
export class ReviewProductCatalogUseCase {
  constructor(
    @Inject(PRODUCT_REPOSITORY) private readonly products: IProductRepository,
    @Inject(STOCK_REPOSITORY) private readonly stocks: IStockRepository,
    @Inject(PRODUCT_LOT_REPOSITORY) private readonly lots: IProductLotRepository,
    @Inject(COMPANY_REPOSITORY) private readonly companies: ICompanyRepository,
    @Inject(CATEGORY_REPOSITORY) private readonly categories: ICategoryRepository,
    @Inject(PRICE_TIER_REPOSITORY) private readonly tiers: IPriceTierRepository,
  ) {}

  private async context(companyId: string, priceTierId: string, branch: BranchEntity) {
    if (!branch.companyIds.includes(companyId)) throw new BadRequestException('La empresa no pertenece a la sucursal seleccionada');
    const company = await this.companies.findById(companyId);
    const tier = await this.tiers.findById(priceTierId);
    if (!company?.isActive) throw new BadRequestException('Empresa no disponible');
    if (!tier?.isActive) throw new BadRequestException('Rango de precio no disponible');
    return { company, tier };
  }

  private categoryValid(product: ProductEntity, categories: CategoryEntity[]) {
    return productCategoryReady(product, categories.find(item => item.id === product.categoryId));
  }

  private reasons(product: ProductEntity, companyId: string, priceTierId: string, branchId: string, categories: CategoryEntity[]) {
    const fields = productCatalogPendingFields(product, { companyId, priceTierId, branchId }).map(field => reasonCodes[field]);
    if (!this.categoryValid(product, categories) && !fields.includes('CATEGORY')) fields.push('CATEGORY');
    if (!fields.length && product.catalogStatus === 'PENDING_REVIEW') fields.push('REVIEW');
    return fields.map(code => ({ code, label: labels[code] }));
  }

  async list(dto: ReviewProductCatalogDto, branch: BranchEntity) {
    const { company, tier } = await this.context(dto.companyId, dto.priceTierId, branch);
    // Diagnose the entire active catalog before filtering and paginating. A
    // missing price on a later page must still appear in the pending list.
    const [catalog, stock, lots, categories] = await Promise.all([
      this.products.findAll({ isActive: true, sort: 'asc' }, 1, 0),
      this.stocks.findByCompany(dto.companyId, 1, 0, branch.id),
      this.lots.findByCompany(dto.companyId, true, branch.id),
      this.categories.findAll(),
    ]);
    const quantities = new Map(stock.data.map(item => [item.productId, item.quantity]));
    const lotQuantities = new Map<string, number>();
    for (const lot of lots) if (lot.isActive && lot.currentQuantity > 0) lotQuantities.set(lot.productId, (lotQuantities.get(lot.productId) || 0) + lot.currentQuantity);
    const rows = catalog.data.map(product => {
      const quantity = (product.tracksLot ? lotQuantities : quantities).get(product.id!) || 0;
      const pending = this.reasons(product, dto.companyId, dto.priceTierId, branch.id!, categories);
      const resolved = resolveCatalogPrice(product, { companyId: dto.companyId, priceTierId: dto.priceTierId, branchId: branch.id });
      const visibleProduct = { ...product, prices: product.prices.filter(price => (!price.branchId || price.branchId === branch.id) && (!price.companyId || price.companyId === dto.companyId)) };
      return { product: visibleProduct, pending, quantity, price: resolved?.price ?? null, priceScope: resolved?.branchId ? 'BRANCH' : 'BASE', dataStatus: pending.length ? 'PENDING' : 'COMPLETE', stockStatus: quantity > 0 ? 'AVAILABLE' : 'EMPTY' };
    });
    const summary = { active: rows.length, pending: rows.filter(row => row.pending.length).length, complete: rows.filter(row => !row.pending.length).length, withoutStock: rows.filter(row => row.quantity <= 0).length };
    const search = normalize(dto.search || '');
    const filtered = rows.filter(row =>
      (dto.status === 'ALL' || row.pending.length > 0)
      && (!dto.reason || row.pending.some(reason => reason.code === dto.reason))
      && (!dto.availability || row.stockStatus === dto.availability)
      && (!search || [row.product.name, ...(row.product.catalogImport?.previousNames || [])].some(name => normalize(name).includes(search))),
    );
    const page = dto.page || 1, limit = dto.limit || 20;
    return { data: filtered.slice((page - 1) * limit, page * limit), total: filtered.length, summary, branchId: branch.id, companyId: company.id, companyName: company.name, priceTierId: tier.id, priceTierName: tier.name };
  }

  async complete(id: string, dto: CompleteProductCatalogDto, branch: BranchEntity, userId: string) {
    if (dto.branchId !== branch.id) throw new BadRequestException('La sucursal cambió. Vuelve a abrir el producto antes de guardar');
    await this.context(dto.companyId, dto.priceTierId, branch);
    const existing = await this.products.findById(id);
    if (!existing || !existing.isActive || existing.catalogImport?.deduplication?.inventoryConsolidated) throw new NotFoundException('Producto activo no disponible');
    const categories = await this.categories.findAll();
    if (dto.categoryId && !this.categoryValid({ ...existing, categoryId: dto.categoryId }, categories)) throw new BadRequestException('Selecciona una categoría activa y clasificada');
    if (dto.unit !== undefined && dto.unit !== 'PENDIENTE') { try { sunatUnit(dto.unit); } catch { throw new BadRequestException('Selecciona una unidad de venta compatible'); } }
    const change: Partial<ProductEntity> = {};
    for (const field of ['categoryId', 'unit', 'taxType'] as const) if (dto[field] !== undefined) change[field] = dto[field];
    if (dto.price !== undefined) {
      change.prices = existing.prices.filter(price => !(price.branchId === branch.id && price.companyId === dto.companyId && price.priceTierId === dto.priceTierId));
      change.prices.push({ branchId: branch.id, companyId: dto.companyId, priceTierId: dto.priceTierId, price: dto.price });
    }
    const merged = { ...existing, ...change };
    change.catalogStatus = this.categoryValid(merged, categories) ? globalProductCatalogStatus(merged) : 'PENDING_REVIEW';
    const product = await this.products.completeCatalog(id, change, dto.expectedUpdatedAt ? new Date(dto.expectedUpdatedAt) : null, { branchId: branch.id!, companyId: dto.companyId, priceTierId: dto.priceTierId, userId });
    if (!product) throw new ConflictException('Otro usuario modificó este producto. Carga los datos actuales y revisa tus cambios antes de guardar');
    return { product, pending: this.reasons(product, dto.companyId, dto.priceTierId, branch.id!, categories) };
  }
}
