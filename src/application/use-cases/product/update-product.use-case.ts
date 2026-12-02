import { Injectable, Inject, NotFoundException, ConflictException } from '@nestjs/common';
import { IProductRepository, PRODUCT_REPOSITORY } from '../../../domain/repositories/product.repository';
import { UpdateProductDto } from '../../dtos/product/update-product.dto';
import { globalProductCatalogStatus } from '../../services/product-catalog-readiness';
import { ProductEntity } from '../../../domain/entities/product.entity';
import { CATEGORY_REPOSITORY, ICategoryRepository } from '../../../domain/repositories/category.repository';

@Injectable()
export class UpdateProductUseCase {
  constructor(
    @Inject(PRODUCT_REPOSITORY) private readonly productRepository: IProductRepository,
    @Inject(CATEGORY_REPOSITORY) private readonly categoryRepository: ICategoryRepository,
  ) {}

  async execute(id: string, dto: UpdateProductDto) {
    const existing = await this.productRepository.findById(id);
    if (!existing) throw new NotFoundException('Producto no encontrado');
    if (dto.name && dto.name.trim().toLocaleLowerCase() !== existing.name.trim().toLocaleLowerCase()) {
      const duplicate = await this.productRepository.findByName(dto.name.trim());
      if (duplicate && duplicate.id !== id) throw new ConflictException('Ya existe una ficha para ese producto. Utiliza la ficha principal.');
    }
    const change: Partial<ProductEntity> = { ...dto };
    const merged = { ...existing, ...dto };
    const category = (await this.categoryRepository.findAll()).find(item => item.id === merged.categoryId) || null;
    change.catalogStatus = globalProductCatalogStatus(merged, category);
    const product = await this.productRepository.update(id, change);
    if (!product) throw new NotFoundException('Producto no encontrado');
    return product;
  }
}
