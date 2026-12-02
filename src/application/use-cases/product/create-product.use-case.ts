import { Injectable, Inject, ConflictException, BadRequestException } from '@nestjs/common';
import { IProductRepository, PRODUCT_REPOSITORY } from '../../../domain/repositories/product.repository';
import { IStockRepository, STOCK_REPOSITORY } from '../../../domain/repositories/stock.repository';
import { CreateProductDto } from '../../dtos/product/create-product.dto';
import { RecordStockMovementUseCase } from '../stock-movement/record-stock-movement.use-case';
import { StockMovementType } from '../../../domain/enums';
import { BranchEntity } from '../../../domain/entities/branch.entity';
import { ProductEntity } from '../../../domain/entities/product.entity';
import { COMPANY_REPOSITORY, ICompanyRepository } from '../../../domain/repositories/company.repository';
import { globalProductCatalogStatus } from '../../services/product-catalog-readiness';
import { CATEGORY_REPOSITORY, ICategoryRepository } from '../../../domain/repositories/category.repository';

@Injectable()
export class CreateProductUseCase {
  constructor(
    @Inject(PRODUCT_REPOSITORY) private readonly productRepository: IProductRepository,
    @Inject(STOCK_REPOSITORY) private readonly stockRepository: IStockRepository,
    private readonly recordStockMovement: RecordStockMovementUseCase,
    @Inject(COMPANY_REPOSITORY) private readonly companyRepository: ICompanyRepository,
    @Inject(CATEGORY_REPOSITORY) private readonly categoryRepository: ICategoryRepository,
  ) {}

  async execute(dto: CreateProductDto, userId: string, branch: BranchEntity) {
    if (!branch?.id) throw new BadRequestException('Selecciona una sucursal para continuar');
    if (dto.branchId && dto.branchId !== branch.id) throw new BadRequestException('La sucursal cambió. Vuelve a la sucursal del formulario antes de guardar');
    const existing = await this.productRepository.findByName(dto.name);
    if (existing) throw new ConflictException(`Ya existe un producto con el nombre "${dto.name}"`);

    const initialStocks = (dto.initialStocks || []).map(stock => ({ ...stock, companyId: stock.companyId.toLowerCase() }));
    if (dto.branchId) {
      for (const price of dto.prices || []) {
        if (price.branchId && price.branchId !== branch.id) throw new BadRequestException('El precio debe corresponder a la sucursal del formulario');
        if (price.companyId) {
          const company = branch.companyIds.includes(price.companyId) ? await this.companyRepository.findById(price.companyId) : null;
          if (!company?.isActive) throw new BadRequestException('La empresa del precio no está disponible en esta sucursal');
        }
      }
    }
    if (dto.tracksLot && initialStocks.some(stock => stock.quantity > 0)) throw new BadRequestException('Crea el producto con stock inicial en cero y registra sus lotes desde Stock o Compras');
    const seenCompanies = new Set<string>();
    for (const stock of initialStocks) {
      if (seenCompanies.has(stock.companyId)) throw new BadRequestException('No repitas la empresa en el stock inicial');
      seenCompanies.add(stock.companyId);
      if (!branch.companyIds.includes(stock.companyId)) throw new BadRequestException('La empresa del stock inicial no pertenece a la sucursal seleccionada');
      const company = await this.companyRepository.findById(stock.companyId);
      if (!company?.isActive) throw new BadRequestException('La empresa del stock inicial no está disponible');
    }

    const categories = await this.categoryRepository.findAll();
    let category = categories.find(item => item.id === dto.categoryId) || null;
    if (!dto.categoryId && dto.saveAsPending) {
      category = categories.find(item => item.isActive && !item.parentId && item.name.trim().toLocaleLowerCase() === 'por clasificar') || null;
      if (!category) category = await this.categoryRepository.ensureUnclassified();
    }
    const categoryId = dto.categoryId || category?.id;
    if (!categoryId) throw new BadRequestException('Selecciona una categoría para crear el producto');

    const data: ProductEntity = {
      name: dto.name, presentation: dto.presentation?.trim() || undefined, description: dto.description, categoryId,
      unit: dto.unit || 'PENDIENTE', activeIngredient: dto.activeIngredient,
      activeIngredients: dto.activeIngredients || [],
      taxType: dto.taxType || (dto.saveAsPending ? 'PENDIENTE' : 'GRAVADO'),
      billingEnabled: dto.billingEnabled ?? true,
      catalogStatus: dto.taxType === 'PENDIENTE' ? 'PENDING_REVIEW' : 'READY',
      prices: dto.prices || [], tracksLot: dto.tracksLot ?? false,
      location: dto.location, isActive: true,
      supplier: dto.supplier, control: dto.control, cultivo: dto.cultivo, dosis: dto.dosis,
    };
    data.catalogStatus = dto.saveAsPending ? 'PENDING_REVIEW' : globalProductCatalogStatus(data, category);

    const positiveStocks = initialStocks.filter(stock => stock.quantity > 0);
    if (!positiveStocks.length) return this.productRepository.create(data);

    return this.productRepository.createWithEffects(data, async product => {
      for (const stock of positiveStocks) {
        await this.stockRepository.upsert(product.id!, stock.companyId, stock.quantity, branch.id);

        await this.recordStockMovement.execute({
          productId: product.id!,
          companyId: stock.companyId,
          branchId: branch.id,
          movementType: StockMovementType.ADJUSTMENT_IN,
          quantity: stock.quantity,
          previousStock: 0,
          newStock: stock.quantity,
          referenceId: product.id!,
          referenceType: 'InitialStock',
          description: 'Stock inicial al crear producto',
          userId,
          date: new Date(),
        });
      }
    });
  }
}
